import { ANDROID_TEST_MAIN_COMPONENT, adbShell } from "./android-settings.ts";
import {
  stillScreen,
  waitForAppFocus,
  waitForLauncherFocus,
} from "./recents.ts";
import { pollUntil } from "./webdriver.ts";

const SETTINGS_ACTION = "android.settings.SETTINGS";
const SETTINGS_APP = "com.android.settings";
const SETTINGS_TASK = /taskId=(\d+): com\.android\.settings\//u;
const SPLIT_TIMEOUT_MS = 30_000;
const LOWER_HALF = "1";
const SHARING = "mWindowingMode=multi-window";

async function settingsTask(): Promise<string> {
  await adbShell("am", "start", "-W", "-a", SETTINGS_ACTION);
  return pollUntil(
    async () => SETTINGS_TASK.exec(await adbShell("am", "stack", "list"))?.[1],
    SPLIT_TIMEOUT_MS,
    "Android's settings among the open apps",
  );
}

async function bringTheAppForward(): Promise<void> {
  await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
  await waitForAppFocus(true);
}

/** Android splits the screen between the app in front and the one it is told to put beside it. */
export async function useSettingsBesideTheApp(): Promise<void> {
  const task = await settingsTask();
  await bringTheAppForward();
  await adbShell(
    `dumpsys activity service SystemUIService WMShell splitscreen moveToSideStage ${task} ${LOWER_HALF}`,
  );
  await pollUntil(
    async () => ((await isSharingTheScreen()) ? true : undefined),
    SPLIT_TIMEOUT_MS,
    "the app beside Android's settings",
  );
  const { width, height } = await stillScreen();
  await adbShell(
    "input",
    "tap",
    String(Math.round(width / 2)),
    String(Math.round(height * 0.75)),
  );
  await waitForAppFocus(false);
}

async function isSharingTheScreen(): Promise<boolean> {
  const activity = await adbShell(
    "dumpsys",
    "activity",
    ANDROID_TEST_MAIN_COMPONENT,
  );
  return activity.includes(SHARING);
}

/** Android can keep the split screen with an empty half, which only the home screen takes apart. */
export async function closeSettings(): Promise<void> {
  await adbShell("am", "force-stop", SETTINGS_APP);
  await adbShell("input", "keyevent", "HOME");
  await waitForLauncherFocus();
  await pollUntil(
    async () => {
      await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
      return (await isSharingTheScreen()) ? undefined : true;
    },
    SPLIT_TIMEOUT_MS,
    "the app on the whole screen",
  );
  await waitForAppFocus(true);
}
