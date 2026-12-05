import {
  type IncomingHttpHeaders,
  type Server as HttpServer,
  createServer as createHttpServer,
  request,
} from "node:http";
import { type Server, type Socket, connect, createServer } from "node:net";

import { afterEach, expect, test } from "vitest";

import type { AttachedDevice } from "./android-device.ts";
import {
  type WebViewProxy,
  currentWebViewVersion,
  fourPartBrowser,
  needsWebViewProxy,
  startWebViewProxy,
  testAppSocket,
} from "./android-webview-proxy.ts";

const SERIAL = "phone-serial";
const PHONE: AttachedDevice = { serial: SERIAL, kind: "physical" };
const EMULATOR: AttachedDevice = { serial: "emulator-5554", kind: "emulator" };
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
const VERSION_BODY = `{\n   "Android-Package": "app.omnileaf.e2e",\n   "Browser": "Chrome/158.0.8127.107.0",\n   "Protocol-Version": "1.3",\n   "webSocketDebuggerUrl": "ws://HOST/devtools/browser"\n}\n`;

function webViewDump(version: string): string {
  return [
    "Current WebView Update Service state",
    `  Current WebView package (name, version): (app.vanadium.webview, ${version})`,
    "  Minimum targetSdkVersion: 33",
  ].join("\n");
}

interface FakePhone {
  readonly adb: (args: readonly string[]) => Promise<string>;
  readonly calls: string[][];
  readonly forwardsOpen: () => string[];
  running: boolean;
  unixSockets: string;
}

const servers: { close(): unknown }[] = [];
const proxies: WebViewProxy[] = [];

afterEach(async () => {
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

function listening<T extends Server | HttpServer>(server: T): Promise<T> {
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve(server);
    });
  });
}

async function fakeDevtools(): Promise<{ port: number; upgrades: string[] }> {
  const upgrades: string[] = [];
  const server = createHttpServer((request, reply) => {
    if (request.url === "/json/version") {
      const body = VERSION_BODY.replace("HOST", request.headers.host ?? "");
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
    running: true,
    unixSockets: UNIX_SOCKETS,
    forwardsOpen: () => [...forwarders.keys()],
    adb: async (args) => {
      phone.calls.push([...args]);
      const [, serial, ...command] = args;
      expect(serial).toBe(SERIAL);
      const line = command.join(" ");
      if (line === `shell pidof app.omnileaf.e2e`) {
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
}> {
  const proxy = await startWebViewProxy(phone.adb, SERIAL, adbServerPort);
  proxies.push(proxy);
  const args: unknown = proxy.capabilities["appium:chromedriverArgs"];
  const argument: unknown = Array.isArray(args) ? args[0] : undefined;
  return {
    proxy,
    relayPort: Number(String(argument).replace("--adb-port=", "")),
  };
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

test("reads the current WebView version from the update service", () => {
  expect(currentWebViewVersion(webViewDump("158.0.8127.107.0"))).toBe(
    "158.0.8127.107.0",
  );
  expect(currentWebViewVersion("Current WebView Update Service state\n")).toBe(
    undefined,
  );
});

test("cuts a five-part browser version to four parts and leaves four parts alone", () => {
  expect(fourPartBrowser("Chrome/158.0.8127.107.0")).toBe(
    "Chrome/158.0.8127.107",
  );
  expect(fourPartBrowser("Chrome/158.0.8127.107")).toBe(
    "Chrome/158.0.8127.107",
  );
});

test("picks only the test app's own devtools socket", () => {
  expect(testAppSocket(`${TEST_PID}\n`, UNIX_SOCKETS)).toBe(TEST_SOCKET);
  expect(testAppSocket("999\n", UNIX_SOCKETS.replace("_999", "_1000"))).toBe(
    undefined,
  );
  expect(testAppSocket("", UNIX_SOCKETS)).toBe(undefined);
});

test.each([
  ["an emulator", EMULATOR, "158.0.8127.107.0", false],
  ["a phone with a four-part WebView", PHONE, "141.0.7390.122", false],
  ["a phone with a five-part WebView", PHONE, "158.0.8127.107.0", true],
] as const)(
  "decides whether the proxy is needed on %s",
  async (_, device, version, needed) => {
    const calls: string[] = [];
    const adb = (args: readonly string[]): Promise<string> => {
      calls.push(args.join(" "));
      return Promise.resolve(webViewDump(version));
    };

    expect(await needsWebViewProxy(adb, device)).toBe(needed);
    expect(calls).toEqual(
      device.kind === "emulator"
        ? []
        : [`-s ${SERIAL} shell dumpsys webviewupdate`],
    );
  },
);

test("answers the version with four parts and changes nothing else", async () => {
  const devtools = await fakeDevtools();
  const phone = fakePhone(devtools.port);
  const { relayPort } = await started(phone);
  const port = await devtoolsPortOf(relayPort);

  const reply = await get(port, "/json/version");

  expect(reply.status).toBe(200);
  expect(reply.body).toBe(
    VERSION_BODY.replace("HOST", `127.0.0.1:${String(port)}`).replace(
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
