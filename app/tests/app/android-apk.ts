import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";

export const ANDROID_TEST_APK = fileURLToPath(
  new URL(
    "../../src-tauri/gen/android/build/test-apk/omnileaf-e2e.apk",
    import.meta.url,
  ),
);

/** A sibling of the export folder, because Gradle may delete anything else in a copy task's output folder, and on disk because the system temporary folder can be memory-backed and too small for a 500 MB APK. */
export const STAGED_APK_PARENT = join(
  dirname(dirname(ANDROID_TEST_APK)),
  "test-apk-staged",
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
  if (packageId !== ANDROID_TEST_APP_ID) {
    throw new Error(
      `refusing Android test APK at ${apk}: expected ${ANDROID_TEST_APP_ID}, found ${packageId || "no package ID"}`,
    );
  }
}

export async function stageTestApk(source: string): Promise<{
  readonly path: string;
  remove(): Promise<void>;
}> {
  await mkdir(STAGED_APK_PARENT, { recursive: true });
  const directory = await mkdtemp(join(STAGED_APK_PARENT, "staged-"));
  const path = join(directory, "omnileaf-e2e.apk");
  const remove = (): Promise<void> =>
    rm(directory, { recursive: true, force: true });
  try {
    try {
      await copyFile(source, path);
      await chmod(path, 0o400);
    } catch (cause) {
      throw new Error(`can't stage the Android test APK at ${source}`, {
        cause,
      });
    }
    await verifyTestApk(path);
    return { path, remove };
  } catch (error) {
    await remove();
    throw error;
  }
}
