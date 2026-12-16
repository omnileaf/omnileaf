import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const ANDROID_TEST_APP_ID = "app.omnileaf.e2e";
export const ANDROID_MAIN_ACTIVITY = "app.omnileaf.MainActivity";
export const ANDROID_TEST_MAIN_COMPONENT = `${ANDROID_TEST_APP_ID}/${ANDROID_MAIN_ACTIVITY}`;

const ADB_TIMEOUT_MS = 30_000;
const ADB_FILE_LIMIT = 16 * 1024 * 1024;
const UNSET_SETTING = "null";

const run = promisify(execFile);

export interface AndroidSetting {
  read(): Promise<string>;
  put(value: string): Promise<void>;
  restore(before: string): Promise<void>;
}

export async function adbShell(...command: readonly string[]): Promise<string> {
  const { stdout } = await run("adb", ["shell", ...command], {
    timeout: ADB_TIMEOUT_MS,
  });
  return stdout.trim();
}

export async function adbFile(path: string): Promise<Buffer> {
  const { stdout } = await run(
    "adb",
    ["exec-out", `cat '${path.replaceAll("'", "'\\''")}'`],
    {
      timeout: ADB_TIMEOUT_MS,
      maxBuffer: ADB_FILE_LIMIT,
      encoding: "buffer",
    },
  );
  return stdout;
}

function settingsCommand(...args: readonly string[]): Promise<string> {
  return adbShell("settings", ...args);
}

export function androidSetting(
  namespace: "system" | "secure" | "global",
  name: string,
): AndroidSetting {
  const put = async (value: string): Promise<void> => {
    await settingsCommand("put", namespace, name, value);
  };
  return {
    read: () => settingsCommand("get", namespace, name),
    put,
    restore: async (before) => {
      if (before === UNSET_SETTING) {
        await settingsCommand("delete", namespace, name);
        return;
      }
      await put(before);
    },
  };
}
