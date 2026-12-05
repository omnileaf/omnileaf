import {
  type IncomingHttpHeaders,
  type Server as HttpServer,
  createServer as createHttpServer,
  request,
} from "node:http";
import { type Server, type Socket, connect, createServer } from "node:net";

import { afterEach, expect, test, vi } from "vitest";

import { adbRelayPort } from "./android-webview-fixtures.ts";
import {
  type WebViewProxy,
  startWebViewProxy,
} from "./android-webview-proxy.ts";

const SERIAL = "phone-serial";
const TEST_PID = "4242";
const TEST_SOCKET = `webview_devtools_remote_${TEST_PID}`;
const UNIX_SOCKETS = [
  "Num       RefCount Protocol Flags    Type St Inode Path",
  "0000000000000000: 00000002 00000000 00010000 0001 01 81234 @webview_devtools_remote_999",
  "0000000000000000: 00000002 00000000 00010000 0001 01 81235 @stetho_com.example.messaging_devtools_remote",
  "0000000000000000: 00000002 00000000 00010000 0001 01 81236 @chrome_devtools_remote",
  `0000000000000000: 00000002 00000000 00010000 0001 01 81237 @${TEST_SOCKET}`,
  "0000000000000000: 00000003 00000000 00000000 0001 03 81238 /dev/socket/zygote",
].join("\n");
const VERSION_BODY = `{\n   "Android-Package": "app.omnileaf.e2e",\n   "Browser": "Chrome/158.0.8127.107.0",\n   "Protocol-Version": "1.3",\n   "webSocketDebuggerUrl": "ws://host.test/devtools/browser"\n}\n`;

interface FakePhone {
  readonly adb: (args: readonly string[]) => Promise<string>;
  readonly calls: string[][];
  readonly forwardsOpen: () => string[];
  readonly failing: Set<string>;
  lookup: Promise<void>;
  running: boolean;
  unixSockets: string;
}

const servers: { close(): unknown }[] = [];
const proxies: WebViewProxy[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(proxies.splice(0).map((proxy) => proxy.stop()));
  for (const server of servers.splice(0)) {
    server.close();
  }
});

function portOf(server: Server | HttpServer): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the fake server has no port");
  }
  return address.port;
}

function listening<T extends Server | HttpServer>(
  server: T,
  host = "127.0.0.1",
): Promise<T> {
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, host, () => {
      resolve(server);
    });
  });
}

async function fakeDevtools(
  cutsReplies = false,
): Promise<{ port: number; upgrades: string[] }> {
  const upgrades: string[] = [];
  const server = createHttpServer((request, reply) => {
    if (cutsReplies) {
      reply.writeHead(200, { "Content-Length": 1000 });
      reply.write(VERSION_BODY.slice(0, 20), () => reply.destroy());
      return;
    }
    if (request.url === "/json/version") {
      const body = VERSION_BODY.replace(
        "host.test",
        request.headers.host ?? "",
      );
      reply.writeHead(200, {
        "Content-Length": Buffer.byteLength(body),
        "Content-Type": "application/json; charset=UTF-8",
      });
      reply.end(body);
      return;
    }
    reply.writeHead(207, "Multi", { "X-Upstream": "kept" });
    reply.end(`list for ${request.headers.host ?? ""}`);
  });
  server.on("upgrade", (request, socket, head) => {
    upgrades.push(`${request.url ?? ""} ${request.headers.host ?? ""}`);
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
    socket.write(head);
    socket.pipe(socket);
  });
  await listening(server);
  return { port: portOf(server), upgrades };
}

function fakePhone(devtoolsPort: number): FakePhone {
  const forwarders = new Map<string, Server>();
  const phone: FakePhone = {
    calls: [],
    failing: new Set(),
    lookup: Promise.resolve(),
    running: true,
    unixSockets: UNIX_SOCKETS,
    forwardsOpen: () => [...forwarders.keys()],
    adb: async (args) => {
      phone.calls.push([...args]);
      const [, serial, ...command] = args;
      expect(serial).toBe(SERIAL);
      const line = command.join(" ");
      if ([...phone.failing].some((failing) => line.startsWith(failing))) {
        throw new Error(`Command failed: adb -s ${SERIAL} ${line}`);
      }
      if (line === `shell pidof app.omnileaf.e2e`) {
        await phone.lookup;
        if (!phone.running) {
          throw new Error("Command failed: adb shell pidof");
        }
        return `${TEST_PID}\n`;
      }
      if (line === "shell cat /proc/net/unix") {
        return phone.unixSockets;
      }
      if (line.startsWith("forward tcp:0 localabstract:")) {
        const forwarder = await listening(
          createServer((client) => {
            const upstream = connect(devtoolsPort, "127.0.0.1");
            client.pipe(upstream).pipe(client);
            client.on("error", () => upstream.destroy());
            upstream.on("error", () => client.destroy());
          }),
        );
        const port = String(portOf(forwarder));
        forwarders.set(port, forwarder);
        return `${port}\n`;
      }
      const removed = /^forward --remove tcp:(\d+)$/.exec(line)?.[1];
      if (removed !== undefined) {
        const forwarder = forwarders.get(removed);
        if (forwarder === undefined) {
          throw new Error(`adb: error: listener 'tcp:${removed}' not found`);
        }
        forwarder.close();
        forwarders.delete(removed);
        return "";
      }
      throw new Error(`unexpected adb ${line}`);
    },
  };
  return phone;
}

async function started(
  phone: FakePhone,
  adbServerPort = 1,
): Promise<{
  proxy: WebViewProxy;
  relayPort: number;
  messages: string[];
}> {
  const messages: string[] = [];
  const proxy = await startWebViewProxy(phone.adb, SERIAL, {
    adbServer: { host: "127.0.0.1", port: adbServerPort },
    log: (message) => messages.push(message),
  });
  proxies.push(proxy);
  return { proxy, relayPort: adbRelayPort(proxy), messages };
}

function adbRequest(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(`${request.length.toString(16).padStart(4, "0")}${request}`);
    });
    let reply = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => (reply += chunk));
    socket.on("end", () => {
      resolve(reply);
    });
    socket.on("error", reject);
  });
}

function held(): { promise: Promise<void>; release: () => void } {
  let release = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function nextTurns(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

interface FakeAdbServer {
  readonly port: number;
  readonly connections: { received: string; closed: boolean }[];
}

async function fakeAdbServer(
  host = "127.0.0.1",
  reply = "OKAY",
): Promise<FakeAdbServer> {
  const connections: FakeAdbServer["connections"] = [];
  const server = await listening(
    createServer((socket) => {
      const connection = { received: "", closed: false };
      connections.push(connection);
      socket.setEncoding("latin1");
      socket.on("data", (chunk: string) => {
        connection.received += chunk;
        socket.write(reply);
      });
      socket.on("close", () => {
        connection.closed = true;
      });
      socket.on("error", () => socket.destroy());
    }),
    host,
  );
  return { port: portOf(server), connections };
}

function adbMessage(request: string): string {
  return `${request.length.toString(16).padStart(4, "0")}${request}`;
}

function firstReply(
  port: number,
  ...chunks: readonly string[]
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      void (async () => {
        for (const [index, chunk] of chunks.entries()) {
          if (index > 0) {
            await nextTurns();
          }
          socket.write(chunk, "latin1");
        }
      })();
    });
    socket.setNoDelay(true);
    socket.setEncoding("latin1");
    socket.once("data", (reply: string) => {
      socket.destroy();
      resolve(reply);
    });
    socket.once("close", () => {
      reject(new Error("the relay closed without a reply"));
    });
    socket.on("error", reject);
  });
}

async function devtoolsPortOf(relayPort: number): Promise<number> {
  const reply = await adbRequest(
    relayPort,
    `host-serial:${SERIAL}:forward:tcp:0;localabstract:${TEST_SOCKET}`,
  );
  expect(reply).toMatch(/^OKAYOKAY[0-9a-f]{4}\d+$/);
  return Number(reply.slice(12));
}

interface Reply {
  readonly status: number | undefined;
  readonly statusText: string | undefined;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

function get(port: number, path: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      { host: "127.0.0.1", port, path, agent: false },
      (answer) => {
        let body = "";
        answer.setEncoding("utf8");
        answer.on("data", (chunk: string) => (body += chunk));
        answer.on("close", () => {
          if (!answer.complete) {
            reject(new Error("the reply was cut short"));
          }
        });
        answer.on("end", () => {
          resolve({
            status: answer.statusCode,
            statusText: answer.statusMessage,
            headers: answer.headers,
            body,
          });
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

function forwardsMade(phone: FakePhone): string[][] {
  return phone.calls.filter((args) => args[3] === "tcp:0");
}

test("answers the version with four parts and changes nothing else", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort } = await started(phone);
  const port = await devtoolsPortOf(relayPort);

  const reply = await get(port, "/json/version");

  expect(reply.status).toBe(200);
  expect(reply.body).toBe(
    VERSION_BODY.replace("host.test", `127.0.0.1:${String(port)}`).replace(
      "Chrome/158.0.8127.107.0",
      "Chrome/158.0.8127.107",
    ),
  );
  expect(reply.headers["content-length"]).toBe(
    String(Buffer.byteLength(reply.body)),
  );
  expect(forwardsMade(phone)).toEqual([
    ["-s", SERIAL, "forward", "tcp:0", `localabstract:${TEST_SOCKET}`],
  ]);
});

test("relays other requests unchanged and keeps the host", async () => {
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port));
  const port = await devtoolsPortOf(relayPort);

  const reply = await get(port, "/json/list");

  expect(reply.status).toBe(207);
  expect(reply.statusText).toBe("Multi");
  expect(reply.headers["x-upstream"]).toBe("kept");
  expect(reply.body).toBe(`list for 127.0.0.1:${String(port)}`);
});

test("relays a WebSocket upgrade byte for byte", async () => {
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port));
  const port = await devtoolsPortOf(relayPort);

  const echoed = await new Promise<string>((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        `GET /devtools/page/7 HTTP/1.1\r\nHost: 127.0.0.1:${String(port)}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n\u0081\u0002hi`,
        "latin1",
      );
    });
    let received = "";
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => {
      received += chunk;
      if (received.endsWith("\u0081\u0002hi")) {
        socket.destroy();
        resolve(received);
      }
    });
    socket.on("error", reject);
  });

  expect(echoed).toMatch(/^HTTP\/1\.1 101 Switching Protocols\r\n/);
  expect(echoed.endsWith("\r\n\r\n\u0081\u0002hi")).toBe(true);
  expect(devtools.upgrades).toEqual([
    `/devtools/page/7 127.0.0.1:${String(port)}`,
  ]);
});

test("answers 502 when the test app is not running", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort } = await started(phone);
  const port = await devtoolsPortOf(relayPort);
  phone.running = false;

  expect((await get(port, "/json/version")).status).toBe(502);
  expect(forwardsMade(phone)).toEqual([]);
});

test("answers 502 when the test app has no devtools socket yet", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort } = await started(phone);
  const port = await devtoolsPortOf(relayPort);
  phone.unixSockets = UNIX_SOCKETS.replace(`@${TEST_SOCKET}`, "@other");

  expect((await get(port, "/json/list")).status).toBe(502);
});

test("relays other adb requests and another app's socket to the adb server", async () => {
  const received: string[] = [];
  const adbServer = await listening(
    createServer((client: Socket) => {
      client.setEncoding("utf8");
      client.on("data", (chunk: string) => {
        received.push(chunk);
        client.end("OKAYfrom-adb");
      });
    }),
  );
  const devtools = await fakeDevtools();
  const { relayPort } = await started(
    fakePhone(devtools.port),
    portOf(adbServer),
  );
  const otherForward = `host-serial:${SERIAL}:forward:tcp:0;localabstract:webview_devtools_remote_999`;

  expect(await adbRequest(relayPort, "host:devices")).toBe("OKAYfrom-adb");
  expect(await adbRequest(relayPort, otherForward)).toBe("OKAYfrom-adb");
  expect(received).toEqual([
    "000chost:devices",
    `${otherForward.length.toString(16).padStart(4, "0")}${otherForward}`,
  ]);
});

test("answers chromedriver's removal of its forward itself", async () => {
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port));
  const port = await devtoolsPortOf(relayPort);

  expect(
    await adbRequest(
      relayPort,
      `host-serial:${SERIAL}:killforward:tcp:${String(port)}`,
    ),
  ).toBe("OKAYOKAY");
});

test("removes each forward when its connection closes", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort } = await started(phone);
  const port = await devtoolsPortOf(relayPort);

  await get(port, "/json/version");
  await get(port, "/json/list");

  await expect.poll(phone.forwardsOpen).toEqual([]);
  expect(forwardsMade(phone)).toHaveLength(2);
});

test("removes open forwards and closes both servers when stopped", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { proxy, relayPort } = await started(phone);
  const port = await devtoolsPortOf(relayPort);
  let closed: Promise<unknown> = Promise.resolve();
  await new Promise<void>((resolve) => {
    const opened = connect(port, "127.0.0.1", () => {
      opened.write(
        `GET /devtools/browser HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`,
      );
    });
    closed = new Promise((ended) => opened.once("close", ended));
    opened.once("data", () => {
      resolve();
    });
  });
  expect(phone.forwardsOpen()).toHaveLength(1);

  await proxy.stop();

  expect(phone.forwardsOpen()).toEqual([]);
  await expect(closed).resolves.toBe(false);
  await expect(get(port, "/json/version")).rejects.toThrow();
  await expect(adbRequest(relayPort, "host:devices")).rejects.toThrow();
});

test("relays to the adb server that ANDROID_ADB_SERVER_ADDRESS and ANDROID_ADB_SERVER_PORT name", async () => {
  const adbServer = await fakeAdbServer("127.0.0.2");
  vi.stubEnv("ANDROID_ADB_SERVER_ADDRESS", "127.0.0.2");
  vi.stubEnv("ANDROID_ADB_SERVER_PORT", String(adbServer.port));
  const devtools = await fakeDevtools();
  const proxy = await startWebViewProxy(fakePhone(devtools.port).adb, SERIAL);
  proxies.push(proxy);

  expect(
    await firstReply(adbRelayPort(proxy), adbMessage("host:devices")),
  ).toBe("OKAY");
  expect(adbServer.connections.map(({ received }) => received)).toEqual([
    adbMessage("host:devices"),
  ]);
});

test.each([
  ["the test app is not running", "shell pidof", /not running/],
  ["its sockets cannot be listed", "shell cat", /sockets/],
  ["the forward cannot be opened", "forward tcp:0", /forward/],
])(
  "says why it answers 502 when %s, without naming the device",
  async (_, failing, message) => {
    const devtools = await fakeDevtools();
    const phone = fakePhone(devtools.port);
    const { relayPort, messages } = await started(phone);
    const port = await devtoolsPortOf(relayPort);
    phone.failing.add(failing);

    expect((await get(port, "/json/list")).status).toBe(502);
    expect(messages).toEqual([expect.stringMatching(message)]);
    expect(messages.join("")).not.toContain(SERIAL);
    expect(messages.join("")).toContain("<device>");
  },
);

test("says when the test app has no devtools socket yet", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort, messages } = await started(phone);
  const port = await devtoolsPortOf(relayPort);
  phone.unixSockets = UNIX_SOCKETS.replace(`@${TEST_SOCKET}`, "@other");

  await get(port, "/json/list");

  expect(messages).toEqual([
    expect.stringMatching(/no WebView devtools socket/),
  ]);
});

test("says when a forward is left behind, without naming the device", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort, messages } = await started(phone);
  const port = await devtoolsPortOf(relayPort);
  phone.failing.add("forward --remove");

  await get(port, "/json/list");

  await expect
    .poll(() => messages)
    .toEqual([expect.stringMatching(/left behind/)]);
  expect(messages.join("")).not.toContain(SERIAL);
  phone.failing.clear();
});

test("says when the adb server cannot be reached", async () => {
  const devtools = await fakeDevtools();
  const { relayPort, messages } = await started(fakePhone(devtools.port));

  await expect(
    firstReply(relayPort, adbMessage("host:devices")),
  ).rejects.toThrow();

  await expect
    .poll(() => messages)
    .toEqual([expect.stringMatching(/adb server/)]);
});

test("survives a WebSocket upgrade reset while it looks up the test app", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort, messages } = await started(phone);
  const port = await devtoolsPortOf(relayPort);
  const lookup = held();
  phone.lookup = lookup.promise;
  phone.running = false;
  const pidofCalls = (): number =>
    phone.calls.filter((args) => args[3] === "pidof").length;
  const before = pidofCalls();
  const uncaught = vi.fn();
  process.on("uncaughtException", uncaught);
  try {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        "GET /devtools/browser HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      );
    });
    const closed = new Promise((resolve) => socket.once("close", resolve));
    await expect.poll(pidofCalls).toBe(before + 1);
    socket.resetAndDestroy();
    await closed;
    lookup.release();
    await expect
      .poll(() => messages)
      .toEqual([expect.stringMatching(/not running/)]);
    await nextTurns();

    expect(uncaught).not.toHaveBeenCalled();
  } finally {
    process.off("uncaughtException", uncaught);
  }
});

test("closes the adb server connection when the client left before it opened", async () => {
  const adbServer = await fakeAdbServer("127.0.0.1", "");
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort } = await started(phone, adbServer.port);
  const lookup = held();
  phone.lookup = lookup.promise;
  const otherForward = `host-serial:${SERIAL}:forward:tcp:0;localabstract:webview_devtools_remote_999`;

  const socket = connect(relayPort, "127.0.0.1", () => {
    socket.write(adbMessage(otherForward), () => socket.resetAndDestroy());
  });
  await new Promise((resolve) => socket.once("close", resolve));
  await expect.poll(() => phone.calls.length).toBeGreaterThan(0);
  lookup.release();

  await expect
    .poll(() => adbServer.connections.map(({ closed }) => closed))
    .toEqual([true]);
});

test("closes relayed adb server connections when stopped", async () => {
  const adbServer = await fakeAdbServer();
  const devtools = await fakeDevtools();
  const { proxy, relayPort } = await started(
    fakePhone(devtools.port),
    adbServer.port,
  );
  const socket = connect(relayPort, "127.0.0.1", () => {
    socket.write(adbMessage(`host:transport:${SERIAL}`));
  });
  socket.on("error", () => socket.destroy());
  await new Promise((resolve) => socket.once("data", resolve));

  await proxy.stop();

  await expect
    .poll(() => adbServer.connections.map(({ closed }) => closed))
    .toEqual([true]);
});

test.each(["/json/version", "/json/list"])(
  "ends the reply when the WebView drops %s partway",
  async (path) => {
    const devtools = await fakeDevtools(true);
    const { relayPort } = await started(fakePhone(devtools.port));
    const port = await devtoolsPortOf(relayPort);

    await expect(get(port, path)).rejects.toThrow();
  },
);

test("reads a forward request split across TCP chunks", async () => {
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port));
  const forward = adbMessage(
    `host-serial:${SERIAL}:forward:tcp:0;localabstract:${TEST_SOCKET}`,
  );

  expect(
    await firstReply(
      relayPort,
      forward.slice(0, 2),
      forward.slice(2, 30),
      forward.slice(30),
    ),
  ).toMatch(/^OKAYOKAY[0-9a-f]{4}\d+$/);
});

test("relays two adb requests sent in one chunk unchanged", async () => {
  const adbServer = await fakeAdbServer();
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port), adbServer.port);
  const both = `${adbMessage(`host:transport:${SERIAL}`)}${adbMessage("shell:getprop")}`;

  await firstReply(relayPort, both);

  await expect
    .poll(() => adbServer.connections.map(({ received }) => received))
    .toEqual([both]);
});

test("relays a second request on a transport connection", async () => {
  const adbServer = await fakeAdbServer();
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port), adbServer.port);
  const socket = connect(relayPort, "127.0.0.1");
  socket.setEncoding("latin1");
  const nextReply = (): Promise<string> =>
    new Promise((resolve) => socket.once("data", resolve));

  socket.write(adbMessage(`host:transport:${SERIAL}`));
  expect(await nextReply()).toBe("OKAY");
  socket.write(adbMessage("shell:getprop"));
  expect(await nextReply()).toBe("OKAY");
  socket.destroy();

  expect(adbServer.connections.map(({ received }) => received)).toEqual([
    `${adbMessage(`host:transport:${SERIAL}`)}${adbMessage("shell:getprop")}`,
  ]);
});

test("relays a forward to the test app's socket on another device untouched", async () => {
  const adbServer = await fakeAdbServer();
  const devtools = await fakeDevtools();
  const { relayPort } = await started(fakePhone(devtools.port), adbServer.port);
  const otherDevice = adbMessage(
    `host-serial:other-serial:forward:tcp:0;localabstract:${TEST_SOCKET}`,
  );

  expect(await firstReply(relayPort, otherDevice)).toBe("OKAY");
  expect(adbServer.connections.map(({ received }) => received)).toEqual([
    otherDevice,
  ]);
});
