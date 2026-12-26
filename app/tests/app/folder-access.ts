import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import {
  type ElementSize,
  type Locator,
  pollUntil,
  type Session,
  type WebElement,
  xpath,
} from "./webdriver.ts";

const APP_DETAILS = "android.settings.APPLICATION_DETAILS_SETTINGS";
const STORAGE_AND_CACHE = xpath("//*[starts-with(@text, 'Storage')]");
const CLEAR_ACCESS = xpath(
  "//*[@resource-id='com.android.settings:id/button'][@text='CLEAR ACCESS' or @text='Clear access']",
);
const ROW_TIMEOUT_MS = 30_000;
const ROW_SETTLES_MS = 2_000;
const SCREEN_SIZE = /(\d+)x(\d+)$/;
const SLOW_ENOUGH_NOT_TO_FLING_MS = 1_000;

/** The most of the screen's height the navigation bar takes on the test screens, where a tap meant for a row under it lands on the bar. */
const NAVIGATION_BAR = 0.075;

async function screenSize(): Promise<ElementSize> {
  const size = SCREEN_SIZE.exec(await adbShell("wm", "size"));
  return { width: Number(size?.[1]), height: Number(size?.[2]) };
}

async function whereTapped(
  row: WebElement,
): Promise<{ readonly at: number; readonly isAboveTheBar: boolean }> {
  const [{ y, height }, screen] = await Promise.all([row.rect(), screenSize()]);
  const at = y + height / 2;
  return { at, isAboveTheBar: at < screen.height * (1 - NAVIGATION_BAR) };
}

async function scrollDownALittle(): Promise<void> {
  const { width, height } = await screenSize();
  const middle = width / 2;
  await adbShell(
    "input",
    "swipe",
    ...[middle, height * 0.6, middle, height * 0.3].map((place) =>
      String(Math.round(place)),
    ),
    String(SLOW_ENOUGH_NOT_TO_FLING_MS),
  );
}

/** Settings keeps a row below the fold out of what a driver sees, and the driver's own scroll takes the page folding its title for the end of the list. */
async function scrollToAndTap(session: Session, row: Locator): Promise<void> {
  /** Where the row was last, since the list's last row stops moving under a bar whose height differs between devices and is then tapped where it is. */
  let lastAt: number | undefined;
  const shown = await pollUntil(
    async () => {
      const found = await session.findWithin(row, ROW_SETTLES_MS);
      if (found !== undefined) {
        const { at, isAboveTheBar } = await whereTapped(found);
        if (isAboveTheBar || at === lastAt) {
          return found;
        }
        lastAt = at;
      }
      await scrollDownALittle();
      return undefined;
    },
    ROW_TIMEOUT_MS,
    `the row at ${row.value}`,
  );
  await shown.click();
}

/** Taps Clear access on the app's own storage page in Android's Settings, which takes back every folder a person granted it. */
export async function clearFolderAccess(session: Session): Promise<void> {
  await adbShell(
    "am",
    "start",
    "-W",
    "-a",
    APP_DETAILS,
    "-d",
    `package:${ANDROID_TEST_APP_ID}`,
  );
  await session.inNativeContext(async () => {
    await scrollToAndTap(session, STORAGE_AND_CACHE);
    await scrollToAndTap(session, CLEAR_ACCESS);
  });
}
