import { adbShell, androidSetting } from "./android-settings.ts";

/** The number Android 14 gives `IActivityManager.setAlwaysFinish`, the only way in that takes effect without a restart. */
const SET_ALWAYS_FINISH = "43";
const setting = androidSetting("global", "always_finish_activities");

async function setAlwaysFinish(on: boolean): Promise<void> {
  const value = on ? "1" : "0";
  await adbShell(
    "service",
    "call",
    "activity",
    SET_ALWAYS_FINISH,
    "i32",
    value,
  );
  if ((await setting.read()) !== value) {
    throw new Error("Android did not take the Don't keep activities setting");
  }
}

/** Undoes what a run left behind when it was stopped before it could put the setting back. */
export async function keepActivitiesAgain(): Promise<void> {
  if ((await setting.read()) === "1") {
    await setAlwaysFinish(false);
  }
}

/** Runs steps while Android destroys each activity as soon as it is left, as it may when memory runs low. */
export async function withoutKeptActivities<T>(
  steps: () => Promise<T>,
): Promise<T> {
  const before = await setting.read();
  await setAlwaysFinish(true);
  try {
    return await steps();
  } finally {
    await setAlwaysFinish(before === "1");
    await setting.restore(before);
  }
}
