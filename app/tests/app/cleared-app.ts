import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { onPhysicalDevice } from "./app-session.ts";
import { pollUntil } from "./webdriver.ts";

const LET_GO_TIMEOUT_MS = 10_000;

/** Whether Android still holds a screen of the app, which it may for a while after the app was stopped. */
async function hasAScreen(): Promise<boolean> {
  const held = await adbShell("dumpsys", "activity", "activities");
  return held
    .split("\n")
    .some(
      (line) =>
        line.includes("Hist") && line.includes(`${ANDROID_TEST_APP_ID}/`),
    );
}

/** Clearing an app while Android holds a screen of it makes Android kill, a second later, whatever then runs under the app's name, a newly started app included. */
export async function clearTestApp(): Promise<void> {
  if (onPhysicalDevice()) {
    throw new Error("only the test app on an emulator may be cleared");
  }
  await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
  await pollUntil(
    async () => ((await hasAScreen()) ? undefined : true),
    LET_GO_TIMEOUT_MS,
    "Android to let go of the stopped app's screen",
  );
  const answer = await adbShell("pm", "clear", ANDROID_TEST_APP_ID);
  if (answer !== "Success") {
    throw new Error(`clearing the test app answered "${answer}"`);
  }
}
