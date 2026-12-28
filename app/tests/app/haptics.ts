import { adbShell, ANDROID_TEST_APP_ID } from "./android-settings.ts";

const REQUEST =
  /createTime: ([\d-]+ [\d:.]+),.*?status: (\w+),.*?opPkg=([\w.]+)/;
const REFUSED = /^ignored/;

/** Android's vibrator service keeps its latest requests, also on an emulator, where nobody can feel them. */
export async function appVibrations(): Promise<readonly string[]> {
  const dump = await adbShell("dumpsys", "vibrator_manager");
  return dump.split("\n").flatMap((line) => {
    const [, createdAt, status = "", owner] = REQUEST.exec(line) ?? [];
    return createdAt !== undefined &&
      owner === ANDROID_TEST_APP_ID &&
      !REFUSED.test(status)
      ? [createdAt]
      : [];
  });
}
