import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import {
  FAILED_SCREENS,
  fileNameFor,
  type FinishedTest,
  hasFailed,
} from "./failed-screen.ts";
import {
  plainShare,
  pngOfScreen,
  type Screen,
  screenNow,
} from "./screen-pixels.ts";
import { waitUntilPanelGone } from "./system-panel.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const RECENTS_KEY = "APP_SWITCH";
const SYSTEM_TIMEOUT_MS = 30_000;
/** Longer than the launcher takes to open an app from its card. */
const TAP_ANSWERED_MS = 5000;
const FOCUSED_WINDOW = /mCurrentFocus=Window\{[^}]*\}/u;
const LAUNCHER = /launcher/iu;
/** The launcher lists its cards from the oldest to the newest. */
const NEWEST_CARD = xpath(
  "(//*[contains(@resource-id, ':id/snapshot')])[last()]",
);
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

export async function showRecents(): Promise<void> {
  await adbShell("input", "keyevent", RECENTS_KEY);
  await waitForLauncherFocus();
  await waitUntilPanelGone();
}

/** Opens recent apps over the app and answers with how much of the app's card one colour fills. */
export async function openRecents(): Promise<number> {
  await showRecents();
  return cardPlainness();
}

/** The picture the last answer was read from, kept because the screen has often moved on by the time its test has failed. */
let judged: Screen | undefined;

export async function cardPlainness(): Promise<number> {
  judged = undefined;
  judged = await stillScreen();
  return plainShare(judged, MIDDLE_OF_THE_CARD);
}

/** Forgets the picture after each test, so a later failure never saves one that isn't its own, and never throws, so what comes after it still runs. */
export async function saveJudgedScreen(test: FinishedTest): Promise<void> {
  const screen = judged;
  judged = undefined;
  if (screen === undefined || !hasFailed(test)) {
    return;
  }
  const name = fileNameFor(test);
  try {
    await mkdir(FAILED_SCREENS, { recursive: true });
    await writeFile(
      join(FAILED_SCREENS, `${name}.judged.png`),
      pngOfScreen(screen),
    );
  } catch (error) {
    console.error(`could not save the judged screen ${name}:`, error);
  }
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

/** Finds the card first, since Android's launcher can leave it half off a small screen, and taps again when the app has not come, since Android drops a touch while the key that opened recent apps is still waiting for a window. */
export async function tapTheCardOnTheNativeScreen(
  session: Session,
  isOpen = isAppFocused,
): Promise<void> {
  let tapAt = 0;
  await pollUntil(
    async () => {
      if (await isOpen()) {
        return true;
      }
      if (performance.now() >= tapAt) {
        await (await session.findWithin(NEWEST_CARD, 0))?.click();
        tapAt = performance.now() + TAP_ANSWERED_MS;
      }
      return undefined;
    },
    SYSTEM_TIMEOUT_MS,
    "the app opened from its card",
  );
}

export async function tapTheCard(session: Session): Promise<void> {
  await session.inNativeContext(() => tapTheCardOnTheNativeScreen(session));
}
