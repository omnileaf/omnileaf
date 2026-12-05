import { expect, test } from "vitest";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { useAppSession } from "./app-session.ts";
import { ELEMENT_TIMEOUT_MS, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const RUNNING_IN_FOREGROUND = 4;
const LIBRARY_HEADING = xpath("//main//h1[normalize-space()='Library']");

const appSession = useAppSession();

async function appState(): Promise<unknown> {
  return appSession().runMobileCommand("queryAppState", {
    appId: ANDROID_TEST_APP_ID,
  });
}

test("leaves the app from Library", async () => {
  await appSession().waitFor(LIBRARY_HEADING);

  await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });

  await expect
    .poll(appState, { timeout: ELEMENT_TIMEOUT_MS })
    .not.toBe(RUNNING_IN_FOREGROUND);
});
