import {
  type IncomingMessage,
  type ServerResponse,
  createServer as createHttpServer,
  request,
} from "node:http";
import { type Server, type Socket, connect, createServer } from "node:net";
import type { Duplex } from "node:stream";

import type { Adb } from "./android-device.ts";
import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import {
  testAppSocket,
  trimmedVersionReply,
} from "./android-webview-version.ts";

export interface AdbServer {
  readonly host: string;
  readonly port: number;
}

export interface WebViewProxyOptions {
  readonly adbServer?: AdbServer;
  readonly log?: (message: string) => void;
}

export interface WebViewProxy {
  readonly capabilities: Readonly<Record<string, unknown>>;
  stop(): Promise<void>;
}

const LOOPBACK = "127.0.0.1";
const DEVICE = "<device>";
const DEFAULT_ADB_SERVER_PORT = 5037;
const ADB_LENGTH_DIGITS = 4;
const ADB_OKAY = "OKAY";
const VERSION_PATH = "/json/version";
const BAD_GATEWAY = 502;
const BAD_GATEWAY_UPGRADE =
  "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n";
function writeToStandardError(message: string): void {
  process.stderr.write(`[webview-proxy] ${message}\n`);
}

function adbServerFromEnvironment(): AdbServer {
  return {
    host: process.env.ANDROID_ADB_SERVER_ADDRESS ?? LOOPBACK,
    port: Number(
      process.env.ANDROID_ADB_SERVER_PORT ?? DEFAULT_ADB_SERVER_PORT,
    ),
  };
}

function adbMessage(text: string): string {
  return `${text.length.toString(16).padStart(ADB_LENGTH_DIGITS, "0")}${text}`;
}

function withContentLength(
  rawHeaders: readonly string[],
  length: number,
): string[] {
  return rawHeaders.map((value, index) =>
    index % 2 === 1 && rawHeaders[index - 1]?.toLowerCase() === "content-length"
      ? String(length)
      : value,
  );
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, LOOPBACK, () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("the WebView proxy has no TCP port"));
        return;
      }
      resolve(address.port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => {
      resolve();
    });
  });
}

function readAdbRequest(
  client: Socket,
): Promise<{ readonly request: string; readonly bytes: Buffer } | undefined> {
  return new Promise((resolve) => {
    let bytes = Buffer.alloc(0);
    const onData = (chunk: Buffer): void => {
      bytes = Buffer.concat([bytes, chunk]);
      if (bytes.length < ADB_LENGTH_DIGITS) {
        return;
      }
      const length = Number.parseInt(
        bytes.subarray(0, ADB_LENGTH_DIGITS).toString(),
        16,
      );
      if (bytes.length < ADB_LENGTH_DIGITS + length) {
        return;
      }
      client.off("data", onData);
      client.off("close", onClose);
      client.pause();
      resolve({
        request: bytes
          .subarray(ADB_LENGTH_DIGITS, ADB_LENGTH_DIGITS + length)
          .toString(),
        bytes,
      });
    };
    const onClose = (): void => {
      resolve(undefined);
    };
    client.on("data", onData);
    client.once("close", onClose);
  });
}

function pipeTogether(client: Duplex, upstream: Socket): void {
  client.on("error", () => upstream.destroy());
  upstream.on("error", () => client.destroy());
  client.on("close", () => upstream.destroy());
  upstream.on("close", () => client.destroy());
  upstream.pipe(client);
  client.pipe(upstream);
  client.resume();
}

/** Some WebView builds, such as Vanadium's, report a five-part version that chromedriver refuses to parse, so chromedriver's adb requests pass through this proxy, which hands it a devtools endpoint reporting the first four parts. */
export async function startWebViewProxy(
  adb: Adb,
  serial: string,
  {
    adbServer = adbServerFromEnvironment(),
    log = writeToStandardError,
  }: WebViewProxyOptions = {},
): Promise<WebViewProxy> {
  const forwards = new Set<string>();
  const openSockets = new Set<Socket>();
  const openings = new Set<Promise<string | undefined>>();
  const upstreams = new WeakMap<Duplex, Promise<string | undefined>>();
  let stopped = false;

  const track = (socket: Socket): Socket => {
    openSockets.add(socket);
    socket.once("close", () => openSockets.delete(socket));
    return socket;
  };
  const adbOnDevice = (...args: readonly string[]): Promise<string> =>
    adb(["-s", serial, ...args]);
  const report = (what: string, error: unknown): void => {
    const reason = error instanceof Error ? error.message : String(error);
    log(`${what}: ${reason.replaceAll(serial, DEVICE)}`);
  };
  async function attempt(
    what: string,
    ...args: readonly string[]
  ): Promise<string | undefined> {
    try {
      return await adbOnDevice(...args);
    } catch (error) {
      report(what, error);
      return undefined;
    }
  }

  async function currentSocket(): Promise<string | undefined> {
    const pids = await attempt(
      `the test app is not running on ${DEVICE}`,
      "shell",
      "pidof",
      ANDROID_TEST_APP_ID,
    );
    if (pids === undefined) {
      return undefined;
    }
    const unixSockets = await attempt(
      `could not list the sockets on ${DEVICE}`,
      "shell",
      "cat",
      "/proc/net/unix",
    );
    if (unixSockets === undefined) {
      return undefined;
    }
    const socket = testAppSocket(pids, unixSockets);
    if (socket === undefined) {
      log(`the test app has no WebView devtools socket on ${DEVICE} yet`);
    }
    return socket;
  }

  async function removeForward(port: string): Promise<void> {
    if (!forwards.has(port)) {
      return;
    }
    try {
      await adbOnDevice("forward", "--remove", `tcp:${port}`);
    } catch (error) {
      if (!(error instanceof Error && error.message.includes("not found"))) {
        report(`forward tcp:${port} on ${DEVICE} is left behind`, error);
        throw error;
      }
    }
    forwards.delete(port);
  }

  async function openUpstream(): Promise<string | undefined> {
    const socket = await currentSocket();
    if (socket === undefined) {
      return undefined;
    }
    const opened = await attempt(
      `could not forward to the test app's WebView on ${DEVICE}`,
      "forward",
      "tcp:0",
      `localabstract:${socket}`,
    );
    if (opened === undefined) {
      return undefined;
    }
    const port = opened.trim();
    forwards.add(port);
    if (stopped) {
      await removeForward(port);
      return undefined;
    }
    return port;
  }

  function upstreamFor(client: Duplex): Promise<string | undefined> {
    const known = upstreams.get(client);
    if (known !== undefined) {
      return known;
    }
    const opened = openUpstream().catch(() => undefined);
    upstreams.set(client, opened);
    openings.add(opened);
    void opened.finally(() => openings.delete(opened));
    client.once("close", () => {
      void opened
        .then((port) => (port === undefined ? undefined : removeForward(port)))
        .catch(() => undefined);
    });
    return opened;
  }

  function relayRequest(
    incoming: IncomingMessage,
    reply: ServerResponse,
    port: string,
  ): void {
    const isVersion =
      incoming.method === "GET" && incoming.url === VERSION_PATH;
    const outgoing = request(
      {
        host: LOOPBACK,
        port: Number(port),
        method: incoming.method,
        path: incoming.url,
        headers: incoming.rawHeaders,
        agent: false,
      },
      (answer) => {
        answer.on("error", () => reply.destroy());
        answer.on("close", () => {
          if (!answer.complete) {
            report(
              "the test app's WebView dropped a reply",
              `${incoming.method ?? ""} ${incoming.url ?? ""}`,
            );
            reply.destroy();
          }
        });
        if (!isVersion) {
          reply.writeHead(
            answer.statusCode ?? BAD_GATEWAY,
            answer.statusMessage,
            answer.rawHeaders,
          );
          answer.pipe(reply);
          return;
        }
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.on("end", () => {
          const body = Buffer.from(
            trimmedVersionReply(Buffer.concat(chunks).toString("utf8")),
          );
          reply.writeHead(
            answer.statusCode ?? BAD_GATEWAY,
            answer.statusMessage,
            withContentLength(answer.rawHeaders, body.length),
          );
          reply.end(body);
        });
      },
    );
    outgoing.on("error", (error) => {
      report("could not reach the test app's WebView", error);
      if (reply.headersSent) {
        reply.destroy();
      } else {
        reply.writeHead(BAD_GATEWAY).end();
      }
    });
    incoming.pipe(outgoing);
  }

  const devtools = createHttpServer((incoming, reply) => {
    void upstreamFor(incoming.socket).then((port) => {
      if (port === undefined) {
        reply.writeHead(BAD_GATEWAY).end();
        return;
      }
      relayRequest(incoming, reply, port);
    });
  });
  devtools.on("connection", track);
  devtools.on(
    "upgrade",
    (incoming: IncomingMessage, client: Duplex, head: Buffer) => {
      client.on("error", () => client.destroy());
      void upstreamFor(client).then((port) => {
        if (port === undefined) {
          client.end(BAD_GATEWAY_UPGRADE);
          return;
        }
        const upstream = connect(Number(port), LOOPBACK, () => {
          if (client.destroyed) {
            upstream.destroy();
            return;
          }
          const headers = [];
          for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
            headers.push(
              `${incoming.rawHeaders[index] ?? ""}: ${incoming.rawHeaders[index + 1] ?? ""}\r\n`,
            );
          }
          upstream.write(
            `${incoming.method ?? "GET"} ${incoming.url ?? "/"} HTTP/${incoming.httpVersion}\r\n${headers.join("")}\r\n`,
          );
          upstream.write(head);
          pipeTogether(client, upstream);
        });
        track(upstream);
        upstream.once("error", (error) => {
          report("could not reach the test app's WebView", error);
          client.destroy();
        });
      });
    },
  );

  const forwardPrefix = `host-serial:${serial}:forward:tcp:0;localabstract:`;
  const interceptedForward = (request: string): string | undefined =>
    request.startsWith(forwardPrefix)
      ? request.slice(forwardPrefix.length)
      : undefined;

  async function serveAdbClient(
    client: Socket,
    devtoolsPort: string,
  ): Promise<void> {
    const first = await readAdbRequest(client);
    if (first === undefined) {
      return;
    }
    const requested = interceptedForward(first.request);
    if (requested !== undefined && requested === (await currentSocket())) {
      client.end(`${ADB_OKAY}${ADB_OKAY}${adbMessage(devtoolsPort)}`);
      return;
    }
    if (
      first.request === `host-serial:${serial}:killforward:tcp:${devtoolsPort}`
    ) {
      client.end(`${ADB_OKAY}${ADB_OKAY}`);
      return;
    }
    const upstream = track(
      connect(adbServer.port, adbServer.host, () => {
        if (client.destroyed) {
          upstream.destroy();
          return;
        }
        upstream.write(first.bytes);
        pipeTogether(client, upstream);
      }),
    );
    upstream.once("error", (error) => {
      report(
        `could not reach the adb server at ${adbServer.host}:${String(adbServer.port)}`,
        error,
      );
      client.destroy();
    });
  }

  const adbRelayTo = (devtoolsPort: string): Server =>
    createServer((client) => {
      track(client);
      client.on("error", () => client.destroy());
      void serveAdbClient(client, devtoolsPort).catch((error: unknown) => {
        report("the adb relay failed a request", error);
        client.destroy();
      });
    });

  const servers: Server[] = [devtools];
  async function stop(): Promise<void> {
    stopped = true;
    for (const socket of openSockets) {
      socket.destroy();
    }
    await Promise.all(servers.map(closeServer));
    await Promise.allSettled([...openings]);
    await Promise.all([...forwards].map(removeForward));
  }

  try {
    const adbRelay = adbRelayTo(String(await listen(devtools)));
    servers.push(adbRelay);
    const relayPort = await listen(adbRelay);
    return {
      capabilities: {
        "appium:chromedriverArgs": [`--adb-port=${String(relayPort)}`],
      },
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
