import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import { plainShare, type Screen, screenNow } from "./screen-pixels.ts";
import { pollUntil } from "./webdriver.ts";

const RECENTS_KEY = "APP_SWITCH";
const SYSTEM_TIMEOUT_MS = 30_000;
const FOCUSED_WINDOW = /mCurrentFocus=Window\{[^}]*\}/u;
const LAUNCHER = /launcher/iu;
const COVER_ID = "app:id/recents_cover";
/** Lies inside the card of the app recent apps opens on, below its header and clear of its neighbours. */
const MIDDLE_OF_THE_CARD = { left: 0.3, right: 0.7, top: 0.25, bottom: 0.6 };

async function focusedWindow(): Promise<string> {
  const windows = await adbShell("dumpsys", "window", "displays");
  return FOCUSED_WINDOW.exec(windows)?.[0] ?? "";
}

export async function isAppFocused(): Promise<boolean> {
  return (await focusedWindow()).includes(` ${ANDROID_TEST_APP_ID}/`);
}

export async function waitForAppFocus(isFocused: boolean): Promise<void> {
  await pollUntil(
    async () => ((await isAppFocused()) === isFocused ? true : undefined),
    SYSTEM_TIMEOUT_MS,
    isFocused ? "the app in use" : "the app no longer in use",
  );
}

export async function waitForLauncherFocus(): Promise<void> {
  await pollUntil(
    async () => (LAUNCHER.test(await focusedWindow()) ? true : undefined),
    SYSTEM_TIMEOUT_MS,
    "the launcher in use",
  );
}

/** Waits for two pictures in a row that are alike, once whatever moves on the screen has come to rest. */
export async function stillScreen(): Promise<Screen> {
  let last = await screenNow();
  return pollUntil(
    async () => {
      const now = await screenNow();
      const isStill = now.pixels.equals(last.pixels);
      last = now;
      return isStill ? now : undefined;
    },
    SYSTEM_TIMEOUT_MS,
    "the screen at rest",
  );
}

/** Opens recent apps over the app and answers with how much of the app's card one colour fills. */
export async function openRecents(): Promise<number> {
  await adbShell("input", "keyevent", RECENTS_KEY);
  await waitForLauncherFocus();
  return cardPlainness();
}

export async function cardPlainness(): Promise<number> {
  return plainShare(await stillScreen(), MIDDLE_OF_THE_CARD);
}

/** Looks in the views of the app's newest screen. */
export async function isPageCovered(): Promise<boolean> {
  const views = await adbShell(
    "dumpsys",
    "activity",
    ANDROID_TEST_MAIN_COMPONENT,
  );
  return views.includes(COVER_ID);
}

export async function tapTheCard(): Promise<void> {
  const { width, height } = await screenNow();
  await adbShell(
    "input",
    "tap",
    String(Math.round(width / 2)),
    String(Math.round(height / 2)),
  );
}
