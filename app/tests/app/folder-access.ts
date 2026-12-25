import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { type Locator, pollUntil, type Session, xpath } from "./webdriver.ts";

const APP_DETAILS = "android.settings.APPLICATION_DETAILS_SETTINGS";
const STORAGE_AND_CACHE = xpath("//*[starts-with(@text, 'Storage')]");
const CLEAR_ACCESS = xpath(
  "//*[@resource-id='com.android.settings:id/button'][@text='CLEAR ACCESS' or @text='Clear access']",
);
const ROW_TIMEOUT_MS = 30_000;
const ROW_SETTLES_MS = 2_000;
const SCREEN_SIZE = /(\d+)x(\d+)$/;
const SLOW_ENOUGH_NOT_TO_FLING_MS = 1_000;

async function scrollDownALittle(): Promise<void> {
  const size = SCREEN_SIZE.exec(await adbShell("wm", "size"));
  const [middle, height] = [Number(size?.[1]) / 2, Number(size?.[2])];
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
  const shown = await pollUntil(
    async () => {
      const found = await session.findWithin(row, ROW_SETTLES_MS);
      if (found === undefined) {
        await scrollDownALittle();
      }
      return found;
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
