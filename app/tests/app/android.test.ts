import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TestProject } from "vitest/node";

import { ANDROID_TEST_APK, STAGED_APK_PARENT } from "./android-apk.ts";
import { setup } from "./android.ts";

const { command } = vi.hoisted(() => ({
  command: vi.fn<(program: string, args: readonly string[]) => string>(),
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

vi.mock("./appium.ts", () => ({
  APPIUM_URL: new URL("http://localhost:4723"),
  startAppium: vi.fn().mockResolvedValue(vi.fn()),
}));

const SERIAL = "phone-serial";
const provide = vi.fn<TestProject["provide"]>();
const project = { provide };

let fixtureDirectory: string;
let sourceApk: string;

beforeEach(() => {
  fixtureDirectory = mkdtempSync(join(tmpdir(), "apk-verification-test-"));
  sourceApk = join(fixtureDirectory, "exported.apk");
});

function stagedCopies(): string[] {
  return readdirSync(STAGED_APK_PARENT).filter((entry) =>
    entry.startsWith("staged-"),
  );
}

afterEach(() => {
  rmSync(fixtureDirectory, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function simulateDevice(packageId: string | Error): void {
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
    expect(existsSync(command.mock.calls[0]?.[1][2] ?? "")).toBe(false);
    expect(stagedCopies()).toEqual([]);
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
    expect(existsSync(verifiedApk)).toBe(false);
    expect(stagedCopies()).toEqual([]);

    expect(command.mock.calls.slice(1, -1).map(([, args]) => args)).toEqual([
      ["devices"],
      ["-s", SERIAL, "install", "-r", verifiedApk],
      ...(fresh
        ? [["-s", SERIAL, "shell", "pm", "clear", "app.omnileaf.e2e"]]
        : []),
      ["logcat", "-c"],
    ]);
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
  },
);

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
  expect(existsSync(command.mock.calls[0]?.[1][2] ?? "")).toBe(false);
  expect(stagedCopies()).toEqual([]);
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
  } finally {
    await teardown();
  }
  expect(existsSync(verifiedApk)).toBe(false);
});

test("refuses a missing exported APK without calling a device", async () => {
  await expect(setup(project, sourceApk)).rejects.toThrow(/stage.*APK/);
  expect(command).not.toHaveBeenCalled();
});
