import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { connect } from "node:net";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TestProject } from "vitest/node";

import { ANDROID_TEST_APK, STAGED_APK_PARENT } from "./android-apk.ts";
import { adbRelayPort, webViewDump } from "./android-webview-fixtures.ts";
import type { WebViewProxy } from "./android-webview-proxy.ts";
import { setup } from "./android.ts";
import { startAppium } from "./appium.ts";

const { command, startedProxies } = vi.hoisted(() => ({
  command: vi.fn<(program: string, args: readonly string[]) => string>(),
  startedProxies: new Array<WebViewProxy>(),
}));

vi.mock("node:child_process", () => ({
  execFile: (
    program: string,
    args: readonly string[],
    _options: unknown,
    callback: (error: Error | null, output?: { stdout: string }) => void,
  ) => {
    try {
      callback(null, { stdout: command(program, args) });
    } catch (error) {
      callback(error instanceof Error ? error : new Error(String(error)));
    }
  },
}));

vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  readdir: vi.fn().mockResolvedValue(["36.0.0", "37.0.0"]),
  writeFile: vi.fn(),
}));

vi.mock("./android-webview-proxy.ts", async (original) => {
  const actual = await original<typeof import("./android-webview-proxy.ts")>();
  return {
    ...actual,
    startWebViewProxy: async (
      ...args: Parameters<typeof actual.startWebViewProxy>
    ) => {
      const proxy = await actual.startWebViewProxy(...args);
      startedProxies.push(proxy);
      return proxy;
    },
  };
});

vi.mock("./appium.ts", () => ({
  APPIUM_URL: new URL("http://localhost:4723"),
  startAppium: vi.fn().mockResolvedValue(vi.fn()),
}));

const SERIAL = "phone-serial";
const provide = vi.fn<TestProject["provide"]>();
const project = { provide };

let fixtureDirectory: string;
let sourceApk: string;
let copyOfAnotherRun: string;

beforeEach(() => {
  mkdirSync(STAGED_APK_PARENT, { recursive: true });
  copyOfAnotherRun = mkdtempSync(join(STAGED_APK_PARENT, "staged-"));
  fixtureDirectory = mkdtempSync(join(tmpdir(), "apk-verification-test-"));
  sourceApk = join(fixtureDirectory, "exported.apk");
});

/** Looks only at the copy this run made and verified first, since a device run in the same checkout keeps its own beside it. */
function expectOwnCopyRemoved(): void {
  const directory = dirname(command.mock.calls[0]?.[1][2] ?? "");
  expect(dirname(directory)).toBe(STAGED_APK_PARENT);
  expect(existsSync(directory)).toBe(false);
  expect(existsSync(copyOfAnotherRun)).toBe(true);
}

afterEach(() => {
  startedProxies.length = 0;
  rmSync(fixtureDirectory, { recursive: true, force: true });
  rmSync(copyOfAnotherRun, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function simulateDevice(
  packageId: string | Error,
  webViewVersion = "141.0.7390.122",
): void {
  writeFileSync(sourceApk, typeof packageId === "string" ? packageId : "");
  vi.stubEnv("ANDROID_HOME", "/sdk");
  vi.stubEnv("ANDROID_SERIAL", SERIAL);
  vi.stubEnv("OMNILEAF_ALLOW_PHYSICAL_DEVICE", SERIAL);
  command.mockImplementation((program: string, args: readonly string[]) => {
    if (program.endsWith("aapt2") || program.endsWith("aapt2.exe")) {
      if (packageId instanceof Error) {
        throw packageId;
      }
      return readFileSync(args[2] ?? "", "utf8");
    }
    if (args[0] === "devices") {
      return `List of devices attached\n${SERIAL}\tdevice\n`;
    }
    if (args[3] === "dumpsys") {
      return webViewDump(webViewVersion);
    }
    return "Success\n";
  });
}

test.each([
  ["app.omnileaf\n", "0"],
  ["app.omnileaf\n", "1"],
  ["app.other\n", "1"],
  ["", "1"],
  [new Error("invalid APK"), "1"],
] as const)(
  "refuses an APK with unknown or wrong package ID (%s) before running adb (fresh=%s)",
  async (packageId, fresh) => {
    simulateDevice(packageId);
    vi.stubEnv("OMNILEAF_ANDROID_TEST_FRESH", fresh);

    await expect(setup(project, sourceApk)).rejects.toThrow(/APK/);
    expect(command.mock.calls.map(([, args]) => args.slice(0, 2))).toEqual([
      ["dump", "packagename"],
    ]);
    expectOwnCopyRemoved();
  },
);

test.each([false, true])(
  "prepares the test package (fresh=%s)",
  async (fresh) => {
    simulateDevice("app.omnileaf.e2e\n");
    vi.stubEnv("OMNILEAF_ANDROID_TEST_FRESH", fresh ? "1" : "0");

    const implementation = command.getMockImplementation();
    command.mockImplementation((program, args) => {
      if (args[0] === "devices") {
        writeFileSync(sourceApk, "app.omnileaf");
      }
      return implementation?.(program, args) ?? "";
    });
    const teardown = await setup(project, sourceApk);
    const verifiedApk = command.mock.calls[0]?.[1][2] ?? "";
    try {
      expect(dirname(dirname(verifiedApk))).toBe(STAGED_APK_PARENT);
      expect(dirname(STAGED_APK_PARENT)).toBe(
        dirname(dirname(ANDROID_TEST_APK)),
      );
      expect(STAGED_APK_PARENT).not.toBe(dirname(ANDROID_TEST_APK));
      expect(readFileSync(verifiedApk, "utf8").trim()).toBe("app.omnileaf.e2e");
      expect(readFileSync(sourceApk, "utf8")).toBe("app.omnileaf");
    } finally {
      await teardown();
    }
    expectOwnCopyRemoved();

    expect(command.mock.calls.slice(1, -1).map(([, args]) => args)).toEqual([
      ["devices"],
      ["-s", SERIAL, "install", "-r", verifiedApk],
      ...(fresh
        ? [["-s", SERIAL, "shell", "pm", "clear", "app.omnileaf.e2e"]]
        : []),
      ["logcat", "-c"],
      ["-s", SERIAL, "shell", "dumpsys", "webviewupdate"],
    ]);
    expect(startedProxies).toEqual([]);
    expect(
      provide.mock.calls.find(([key]) => key === "appUnderTest"),
    ).toMatchObject([
      "appUnderTest",
      {
        capabilities: {
          "appium:appPackage": "app.omnileaf.e2e",
          "appium:appActivity": "app.omnileaf.MainActivity",
          "appium:noReset": true,
        },
      },
    ]);
    expect(
      provide.mock.calls.find(([key]) => key === "appUnderTest")?.[1],
    ).not.toHaveProperty(["capabilities", "appium:chromedriverArgs"]);
  },
);

function refusesConnections(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      resolve(true);
    });
  });
}

test("routes chromedriver's adb through the WebView proxy when the phone's WebView has a five-part version, and stops it after", async () => {
  simulateDevice("app.omnileaf.e2e", "158.0.8127.107.0");
  vi.stubEnv("OMNILEAF_ANDROID_TEST_FRESH", "0");

  const teardown = await setup(project, sourceApk);
  const relayPort = adbRelayPort(startedProxies[0]);
  try {
    expect(startedProxies).toHaveLength(1);
    expect(
      provide.mock.calls.find(([key]) => key === "appUnderTest"),
    ).toMatchObject([
      "appUnderTest",
      {
        capabilities: {
          "appium:chromedriverArgs": [`--adb-port=${String(relayPort)}`],
          "appium:autoWebview": true,
          "appium:showChromedriverLog": true,
        },
      },
    ]);
    expect(await refusesConnections(relayPort)).toBe(false);
  } finally {
    await teardown();
  }
  expect(await refusesConnections(relayPort)).toBe(true);
});

test("stops the WebView proxy when Appium fails to start", async () => {
  simulateDevice("app.omnileaf.e2e", "158.0.8127.107.0");
  vi.stubEnv("OMNILEAF_ANDROID_TEST_FRESH", "0");
  vi.mocked(startAppium).mockRejectedValueOnce(new Error("appium failed"));

  await expect(setup(project, sourceApk)).rejects.toThrow("appium failed");
  expect(startedProxies).toHaveLength(1);
  expect(await refusesConnections(adbRelayPort(startedProxies[0]))).toBe(true);
  expectOwnCopyRemoved();
  expect(provide).not.toHaveBeenCalledWith("appUnderTest", expect.anything());
});

test("stops a fresh run if the phone refuses to install the test app", async () => {
  simulateDevice("app.omnileaf.e2e");
  vi.stubEnv("OMNILEAF_ANDROID_TEST_FRESH", "1");
  command
    .mockImplementationOnce(() => "app.omnileaf.e2e")
    .mockImplementationOnce(
      () => `List of devices attached\n${SERIAL}\tdevice\n`,
    )
    .mockImplementationOnce(() => {
      throw new Error("INSTALL_FAILED_UPDATE_INCOMPATIBLE");
    });

  await expect(setup(project, sourceApk)).rejects.toThrow(
    "INSTALL_FAILED_UPDATE_INCOMPATIBLE",
  );
  expect(command).toHaveBeenCalledTimes(3);
  expectOwnCopyRemoved();
  expect(provide).not.toHaveBeenCalled();
});

test("gives Appium the verified copy for later emulator sessions and reinstalls", async () => {
  simulateDevice("app.omnileaf.e2e");
  vi.stubEnv("ANDROID_SERIAL", "emulator-5554");
  const implementation = command.getMockImplementation();
  command.mockImplementation((program, args) => {
    if (args[0] === "devices") {
      writeFileSync(sourceApk, "app.omnileaf");
      return "List of devices attached\nemulator-5554\tdevice\n";
    }
    if (args[3] === "getprop") {
      return "1\n";
    }
    return implementation?.(program, args) ?? "";
  });

  const teardown = await setup(project, sourceApk);
  const verifiedApk = command.mock.calls[0]?.[1][2] ?? "";
  try {
    expect(readFileSync(verifiedApk, "utf8")).toBe("app.omnileaf.e2e");
    expect(
      provide.mock.calls.find(([key]) => key === "appUnderTest"),
    ).toMatchObject([
      "appUnderTest",
      { capabilities: { "appium:app": verifiedApk, "appium:noSign": true } },
    ]);
    expect(
      provide.mock.calls.find(([key]) => key === "appUnderTest")?.[1],
    ).not.toHaveProperty(["capabilities", "appium:chromedriverArgs"]);
    expect(command.mock.calls.map(([, args]) => args)).not.toContainEqual(
      expect.arrayContaining(["dumpsys"]),
    );
    expect(startedProxies).toEqual([]);
  } finally {
    await teardown();
  }
  expect(existsSync(verifiedApk)).toBe(false);
});

function simulateEmulator(alwaysFinish: string): () => string {
  let setting = alwaysFinish;
  simulateDevice("app.omnileaf.e2e");
  vi.stubEnv("ANDROID_SERIAL", "emulator-5554");
  const implementation = command.getMockImplementation();
  command.mockImplementation((program, args) => {
    if (args[0] === "devices") {
      return "List of devices attached\nemulator-5554\tdevice\n";
    }
    if (args[3] === "getprop") {
      return "1\n";
    }
    if (args.includes("service")) {
      setting = args.at(-1) ?? "";
    }
    if (args.includes("always_finish_activities")) {
      return `${setting}\n`;
    }
    return implementation?.(program, args) ?? "";
  });
  return () => setting;
}

test("lets an emulator keep its activities again after a run that was stopped while it could not", async () => {
  const setting = simulateEmulator("1");

  const teardown = await setup(project, sourceApk);
  await teardown();

  expect(setting()).toBe("0");
});

test.each(["0", "null"])(
  "leaves an emulator that keeps its activities as it is (%s)",
  async (kept) => {
    simulateEmulator(kept);

    const teardown = await setup(project, sourceApk);
    await teardown();

    expect(command.mock.calls.map(([, args]) => args)).not.toContainEqual(
      expect.arrayContaining(["service"]),
    );
  },
);

test("refuses a missing exported APK without calling a device", async () => {
  await expect(setup(project, sourceApk)).rejects.toThrow(/stage.*APK/);
  expect(command).not.toHaveBeenCalled();
});
