import { expect, test } from "vitest";

import type { AttachedDevice } from "./android-device.ts";
import { webViewDump } from "./android-webview-fixtures.ts";
import {
  currentWebViewVersion,
  fourPartBrowser,
  needsWebViewProxy,
  testAppSocket,
  trimmedVersionReply,
} from "./android-webview-version.ts";

const SERIAL = "phone-serial";
const PHONE: AttachedDevice = { serial: SERIAL, kind: "physical" };
const EMULATOR: AttachedDevice = { serial: "emulator-5554", kind: "emulator" };
const TEST_SOCKET = "webview_devtools_remote_4242";
const UNIX_SOCKETS = [
  "Num       RefCount Protocol Flags    Type St Inode Path",
  "0000000000000000: 00000002 00000000 00010000 0001 01 81234 @webview_devtools_remote_999",
  "0000000000000000: 00000002 00000000 00010000 0001 01 81235 @stetho_com.example.messaging_devtools_remote",
  "0000000000000000: 00000002 00000000 00010000 0001 01 81236 @chrome_devtools_remote",
  `0000000000000000: 00000002 00000000 00010000 0001 01 81237 @${TEST_SOCKET}`,
  "0000000000000000: 00000003 00000000 00000000 0001 03 81238 /dev/socket/zygote",
].join("\n");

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
  expect(testAppSocket("4242\n", UNIX_SOCKETS)).toBe(TEST_SOCKET);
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

test.each([
  "Chrome",
  "Chrome/158.0.beta.107.0",
  "Chrome/",
  "158.0.8127.107.0.1x",
])(
  "leaves a browser value it cannot read as four numbers alone (%s)",
  (browser) => {
    expect(fourPartBrowser(browser)).toBe(browser);
  },
);

test.each([
  '{"Protocol-Version": "1.3"}',
  '{"Browser": 158}',
  '{"Browser": "Chrome/158.0.beta.107.0"}',
  "not json",
])("leaves a version reply without a readable Browser alone (%s)", (body) => {
  expect(trimmedVersionReply(body)).toBe(body);
});
