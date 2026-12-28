import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import { scrollToAndTap } from "./scroll-to-row.ts";
import { type Session, xpath } from "./webdriver.ts";

const APP_DETAILS = "android.settings.APPLICATION_DETAILS_SETTINGS";
/** Opens Settings anew, which would otherwise come back on the page it was left on. */
const CLOSED_FIRST = "-S";
const STORAGE_AND_CACHE = xpath("//*[starts-with(@text, 'Storage')]");
const CLEAR_ACCESS = xpath(
  "//*[@resource-id='com.android.settings:id/button'][@text='CLEAR ACCESS' or @text='Clear access']",
);

/** Taps Clear access on the app's own storage page in Android's Settings, which takes back every folder a person granted it. The app comes back before its page is asked for, since Android freezes an app it has covered for a few seconds. */
export async function clearFolderAccess(session: Session): Promise<void> {
  await adbShell(
    "am",
    "start",
    CLOSED_FIRST,
    "-W",
    "-a",
    APP_DETAILS,
    "-d",
    `package:${ANDROID_TEST_APP_ID}`,
  );
  await session.inNativeContext(async () => {
    await scrollToAndTap(session, STORAGE_AND_CACHE);
    await scrollToAndTap(session, CLEAR_ACCESS);
    await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
  });
}
