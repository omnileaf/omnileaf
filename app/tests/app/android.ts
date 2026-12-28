import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type { TestProject } from "vitest/node";

import { keepActivitiesAgain } from "./always-finish.ts";
import { ANDROID_TEST_APK, stageTestApk } from "./android-apk.ts";
import {
  ALLOWED_PHYSICAL_SERIAL,
  attachedDevices,
  chooseTestDevice,
  type AttachedDevice,
  appCapabilities,
} from "./android-device.ts";
import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import {
  type WebViewProxy,
  startWebViewProxy,
} from "./android-webview-proxy.ts";
import { needsWebViewProxy } from "./android-webview-version.ts";
import { APPIUM_URL, startAppium } from "./appium.ts";

const DEVICE_LOG = fileURLToPath(
  new URL("../../test-results/logcat.txt", import.meta.url),
);
const INSTALL_TIMEOUT_MS = 180_000;
const ADB_TIMEOUT_MS = 30_000;
const DEVICE_LOG_MAX_BYTES = 64 * 1024 * 1024;
const WEBVIEW_TIMEOUT_MS = 60_000;

const run = promisify(execFile);

async function adbOutput(args: readonly string[]): Promise<string> {
  const { stdout } = await run("adb", [...args], { timeout: ADB_TIMEOUT_MS });
  return stdout;
}

async function chosenDevice(): Promise<AttachedDevice> {
  return chooseTestDevice(
    await attachedDevices(adbOutput),
    process.env.ANDROID_SERIAL,
    process.env[ALLOWED_PHYSICAL_SERIAL],
  );
}

async function clearDeviceLog(): Promise<void> {
  await run("adb", ["logcat", "-c"], { timeout: ADB_TIMEOUT_MS });
}

async function saveDeviceLog(): Promise<void> {
  const { stdout } = await run("adb", ["logcat", "-d"], {
    timeout: ADB_TIMEOUT_MS,
    maxBuffer: DEVICE_LOG_MAX_BYTES,
  });
  await writeFile(DEVICE_LOG, stdout);
}

async function prepareDevice(
  device: AttachedDevice,
  apk: string,
): Promise<void> {
  if (device.kind === "physical") {
    await run("adb", ["-s", device.serial, "install", "-r", apk], {
      timeout: INSTALL_TIMEOUT_MS,
    });
    if (process.env.OMNILEAF_ANDROID_TEST_FRESH === "1") {
      const result = await adbOutput([
        "-s",
        device.serial,
        "shell",
        "pm",
        "clear",
        ANDROID_TEST_APP_ID,
      ]);
      if (result.trim() !== "Success") {
        throw new Error(
          `could not clear ${ANDROID_TEST_APP_ID} on ${device.serial}: ${result.trim()}`,
        );
      }
    }
  }
}

async function runAll(
  ...steps: readonly (() => Promise<void>)[]
): Promise<void> {
  const [step, ...rest] = steps;
  if (step === undefined) {
    return;
  }
  try {
    await step();
  } finally {
    await runAll(...rest);
  }
}

export async function setup(
  project: Pick<TestProject, "provide">,
  sourceApk = ANDROID_TEST_APK,
): Promise<() => Promise<void>> {
  const staged = await stageTestApk(sourceApk);
  let stopAppium: (() => Promise<void>) | undefined;
  let webViewProxy: WebViewProxy | undefined;
  try {
    const device = await chosenDevice();
    await prepareDevice(device, staged.path);
    process.env.ANDROID_SERIAL = device.serial;
    if (device.kind === "emulator") {
      await keepActivitiesAgain();
    }
    await clearDeviceLog();
    if (await needsWebViewProxy(adbOutput, device)) {
      webViewProxy = await startWebViewProxy(adbOutput, device.serial);
    }
    stopAppium = await startAppium(["uiautomator2:chromedriver_autodownload"]);
    project.provide("androidDeviceKind", device.kind);
    project.provide("appUnderTest", {
      server: APPIUM_URL.href,
      capabilities: {
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        ...appCapabilities(device, staged.path),
        "appium:autoWebview": true,
        "appium:autoWebviewTimeout": WEBVIEW_TIMEOUT_MS,
        "appium:showChromedriverLog": true,
        ...webViewProxy?.capabilities,
      },
    });
  } catch (error) {
    await runAll(
      async () => stopAppium?.(),
      async () => webViewProxy?.stop(),
      () => staged.remove(),
    );
    throw error;
  }

  return () =>
    runAll(
      async () => {
        await stopAppium();
        await saveDeviceLog();
      },
      async () => webViewProxy?.stop(),
      () => staged.remove(),
    );
}
