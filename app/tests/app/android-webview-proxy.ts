import {
  type IncomingMessage,
  type ServerResponse,
  createServer as createHttpServer,
  request,
} from "node:http";
import { type Server, type Socket, connect, createServer } from "node:net";
import type { Duplex } from "node:stream";

import type { Adb, AttachedDevice } from "./android-device.ts";
import { ANDROID_TEST_APP_ID } from "./android-settings.ts";

export interface WebViewProxy {
  readonly capabilities: Readonly<Record<string, unknown>>;
  stop(): Promise<void>;
}

const LOOPBACK = "127.0.0.1";
const DEFAULT_ADB_SERVER_PORT = 5037;
const ADB_LENGTH_DIGITS = 4;
const ADB_OKAY = "OKAY";
const CHROME_VERSION_PARTS = 4;
const VERSION_PATH = "/json/version";
const DEVTOOLS_SOCKET_PREFIX = "webview_devtools_remote_";
const BAD_GATEWAY = 502;
const BAD_GATEWAY_UPGRADE =
  "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n";
const CURRENT_WEBVIEW =
  /Current WebView package \(name, version\): \(([^,]+), ([^)]+)\)/;

export function currentWebViewVersion(dump: string): string | undefined {
  return CURRENT_WEBVIEW.exec(dump)?.[2]?.trim();
}

function isNumericPart(part: string): boolean {
  return /^\d+$/.test(part);
}

export function hasFourPartVersion(version: string): boolean {
  const parts = version.split(".");
  return parts.length === CHROME_VERSION_PARTS && parts.every(isNumericPart);
}

export function fourPartBrowser(browser: string): string {
  const slash = browser.indexOf("/");
  const parts = browser.slice(slash + 1).split(".");
  const leading = parts.slice(0, CHROME_VERSION_PARTS);
  if (
    slash < 0 ||
    parts.length <= CHROME_VERSION_PARTS ||
    !leading.every(isNumericPart)
  ) {
    return browser;
  }
  return `${browser.slice(0, slash + 1)}${leading.join(".")}`;
}

function browserOf(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "object" && parsed !== null && "Browser" in parsed) {
      return typeof parsed.Browser === "string" ? parsed.Browser : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function trimmedVersionReply(body: string): string {
  const browser = browserOf(body);
  if (browser === undefined) {
    return body;
  }
  return body.replace(
    JSON.stringify(browser),
    JSON.stringify(fourPartBrowser(browser)),
  );
}

export function testAppSocket(
  pids: string,
  unixSockets: string,
): string | undefined {
  const listening = new Set(
    unixSockets.split("\n").map((line) => line.trim().split(/\s+/).at(-1)),
  );
  return pids
    .trim()
    .split(/\s+/)
    .filter(isNumericPart)
    .map((pid) => `${DEVTOOLS_SOCKET_PREFIX}${pid}`)
    .find((socket) => listening.has(`@${socket}`));
}

export async function needsWebViewProxy(
  adb: Adb,
  device: AttachedDevice,
): Promise<boolean> {
  if (device.kind === "emulator") {
    return false;
  }
  const version = currentWebViewVersion(
    await adb(["-s", device.serial, "shell", "dumpsys", "webviewupdate"]),
  );
  return version !== undefined && !hasFourPartVersion(version);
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
  adbServerPort = Number(
    process.env.ANDROID_ADB_SERVER_PORT ?? DEFAULT_ADB_SERVER_PORT,
  ),
): Promise<WebViewProxy> {
  const forwards = new Set<string>();
  const openSockets = new Set<Socket>();
  const openings = new Set<Promise<string | undefined>>();
  const upstreams = new WeakMap<Duplex, Promise<string | undefined>>();
  let stopped = false;

  const adbOnDevice = (...args: readonly string[]): Promise<string> =>
    adb(["-s", serial, ...args]);

  async function currentSocket(): Promise<string | undefined> {
    let pids: string;
    try {
      pids = await adbOnDevice("shell", "pidof", ANDROID_TEST_APP_ID);
    } catch {
      return undefined;
    }
    return testAppSocket(
      pids,
      await adbOnDevice("shell", "cat", "/proc/net/unix"),
    );
  }

  async function removeForward(port: string): Promise<void> {
    if (!forwards.has(port)) {
      return;
    }
    try {
      await adbOnDevice("forward", "--remove", `tcp:${port}`);
    } catch (error) {
      if (!(error instanceof Error && error.message.includes("not found"))) {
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
    const port = (
      await adbOnDevice("forward", "tcp:0", `localabstract:${socket}`)
    ).trim();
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
    outgoing.on("error", () => {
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
  devtools.on("connection", (socket: Socket) => {
    openSockets.add(socket);
    socket.once("close", () => openSockets.delete(socket));
  });
  devtools.on(
    "upgrade",
    (incoming: IncomingMessage, client: Duplex, head: Buffer) => {
      void upstreamFor(client).then((port) => {
        if (port === undefined) {
          client.end(BAD_GATEWAY_UPGRADE);
          return;
        }
        const upstream = connect(Number(port), LOOPBACK, () => {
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
        upstream.once("error", () => client.destroy());
      });
    },
  );

  let devtoolsPort = "";
  const forwardPrefix = `host-serial:${serial}:forward:tcp:0;localabstract:`;
  const interceptedForward = (request: string): string | undefined =>
    request.startsWith(forwardPrefix)
      ? request.slice(forwardPrefix.length)
      : undefined;
  const ownKillForward = (request: string): boolean =>
    request === `host-serial:${serial}:killforward:tcp:${devtoolsPort}`;

  async function serveAdbClient(client: Socket): Promise<void> {
    const first = await readAdbRequest(client);
    if (first === undefined) {
      return;
    }
    const requested = interceptedForward(first.request);
    if (requested !== undefined && requested === (await currentSocket())) {
      client.end(`${ADB_OKAY}${ADB_OKAY}${adbMessage(devtoolsPort)}`);
      return;
    }
    if (ownKillForward(first.request)) {
      client.end(`${ADB_OKAY}${ADB_OKAY}`);
      return;
    }
    const upstream = connect(adbServerPort, LOOPBACK, () => {
      upstream.write(first.bytes);
      pipeTogether(client, upstream);
    });
    upstream.once("error", () => client.destroy());
  }

  const adbRelay = createServer((client) => {
    openSockets.add(client);
    client.once("close", () => openSockets.delete(client));
    client.on("error", () => client.destroy());
    void serveAdbClient(client).catch(() => client.destroy());
  });

  async function stop(): Promise<void> {
    stopped = true;
    for (const socket of openSockets) {
      socket.destroy();
    }
    await Promise.all([closeServer(devtools), closeServer(adbRelay)]);
    await Promise.allSettled([...openings]);
    await Promise.all([...forwards].map(removeForward));
  }

  try {
    devtoolsPort = String(await listen(devtools));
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
