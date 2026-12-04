import { afterEach, expect, test, vi } from "vitest";
import type { TestProject } from "vitest/node";

import { ANDROID_TEST_APK } from "./android-apk.ts";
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

vi.mock("node:fs/promises", () => ({
  readdir: vi.fn().mockResolvedValue(["36.0.0", "37.0.0"]),
  writeFile: vi.fn(),
}));

vi.mock("./appium.ts", () => ({
  APPIUM_URL: new URL("http://localhost:4723"),
  startAppium: vi.fn(),
}));

const SERIAL = "phone-serial";
const provide = vi.fn<TestProject["provide"]>();
const project = { provide };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function simulateDevice(packageId: string | Error): void {
  vi.stubEnv("ANDROID_HOME", "/sdk");
  vi.stubEnv("ANDROID_SERIAL", SERIAL);
  vi.stubEnv("OMNILEAF_ALLOW_PHYSICAL_DEVICE", SERIAL);
  command.mockImplementation((program: string, args: readonly string[]) => {
    if (program.endsWith("aapt2") || program.endsWith("aapt2.exe")) {
      if (packageId instanceof Error) {
        throw packageId;
      }
      return packageId;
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

    await expect(setup(project)).rejects.toThrow(/APK/);
    expect(command.mock.calls.map(([, args]) => args.slice(0, 2))).toEqual([
      ["dump", "packagename"],
    ]);
  },
);

test.each([false, true])(
  "prepares the test package (fresh=%s)",
  async (fresh) => {
    simulateDevice("app.omnileaf.e2e\n");
    vi.stubEnv("OMNILEAF_ANDROID_TEST_FRESH", fresh ? "1" : "0");

    await setup(project);

    expect(command.mock.calls.slice(1).map(([, args]) => args)).toEqual([
      ["devices"],
      ["-s", SERIAL, "install", "-r", ANDROID_TEST_APK],
      ...(fresh
        ? [["-s", SERIAL, "shell", "pm", "clear", "app.omnileaf.e2e"]]
        : []),
      ["logcat", "-c"],
    ]);
    expect(ANDROID_TEST_APK).toMatch(/omnileaf-e2e\.apk$/);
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

  await expect(setup(project)).rejects.toThrow(
    "INSTALL_FAILED_UPDATE_INCOMPATIBLE",
  );
  expect(command).toHaveBeenCalledTimes(3);
  expect(provide).not.toHaveBeenCalled();
});
