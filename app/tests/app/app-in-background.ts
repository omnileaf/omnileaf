import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { followRestartedApp, showTheOnlyPage } from "./restarted-app.ts";
import { pollUntil, type Session } from "./webdriver.ts";

const LEAVE_SCREEN_TIMEOUT_MS = 30_000;
const STAYS_IN_THE_BACKGROUND = -1;
const IN_THE_BACKGROUND = 3;

export async function putAppInTheBackground(session: Session): Promise<void> {
  await session.runMobileCommand("backgroundApp", {
    seconds: STAYS_IN_THE_BACKGROUND,
  });
  await pollUntil(
    async () => {
      const state = await session.runMobileCommand("queryAppState", {
        appId: ANDROID_TEST_APP_ID,
      });
      return state === IN_THE_BACKGROUND ? true : undefined;
    },
    LEAVE_SCREEN_TIMEOUT_MS,
    "the app in the background",
  );
}

export async function bringAppBack(session: Session): Promise<void> {
  await session.runMobileCommand("activateApp", { appId: ANDROID_TEST_APP_ID });
}

/** Android stops a backgrounded app's process this way when memory runs low, and leaves its granted folders with it. */
export async function restartAppAsAndroidWould(
  session: Session,
): Promise<void> {
  await putAppInTheBackground(session);
  await pollUntil(
    async () => {
      await adbShell("am", "kill", ANDROID_TEST_APP_ID);
      const running = await adbShell(`pidof ${ANDROID_TEST_APP_ID} || true`);
      return running === "" ? true : undefined;
    },
    LEAVE_SCREEN_TIMEOUT_MS,
    "the app's process to stop",
  );
  await bringAppBack(session);
  await followRestartedApp(session);
}

/** Opens the app again once Android has closed its screen, and turns to the page of the new one. */
export async function reopen(session: Session): Promise<void> {
  await bringAppBack(session);
  await showTheOnlyPage(session);
}
