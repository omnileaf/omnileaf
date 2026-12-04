import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { ANDROID_APP_ID } from "./android-settings.ts";

export const ANDROID_TEST_APK = fileURLToPath(
  new URL(
    "../../src-tauri/gen/android/build/e2e-app/outputs/apk/universal/debug/omnileaf-e2e.apk",
    import.meta.url,
  ),
);

const run = promisify(execFile);

async function aapt2(): Promise<string> {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  if (!sdk) {
    throw new Error("set ANDROID_HOME to the Android SDK");
  }
  const tools = join(sdk, "build-tools");
  const versions = await readdir(tools);
  const version = versions
    .filter((entry) => /^\d+\.\d+\.\d+$/.test(entry))
    .sort((left, right) => left.localeCompare(right, "en", { numeric: true }))
    .at(-1);
  if (version === undefined) {
    throw new Error(`install Android SDK Build-Tools under ${tools}`);
  }
  return join(
    tools,
    version,
    process.platform === "win32" ? "aapt2.exe" : "aapt2",
  );
}

export async function verifyTestApk(apk: string): Promise<void> {
  let packageId: string;
  try {
    const { stdout } = await run(await aapt2(), ["dump", "packagename", apk], {
      timeout: 30_000,
    });
    packageId = stdout.trim();
  } catch (cause) {
    throw new Error(`can't read the Android test APK manifest at ${apk}`, {
      cause,
    });
  }
  if (packageId !== ANDROID_APP_ID) {
    throw new Error(
      `refusing Android test APK at ${apk}: expected ${ANDROID_APP_ID}, found ${packageId || "no package ID"}`,
    );
  }
}
