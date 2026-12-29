import { expect, test } from "vitest";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { shownPage, useAppSession } from "./app-session.ts";
import { ELEMENT_TIMEOUT_MS } from "./webdriver.ts";

const BACK_KEY = 4;
const RUNNING_IN_FOREGROUND = 4;

const appSession = useAppSession();

async function appState(): Promise<unknown> {
  return appSession().runMobileCommand("queryAppState", {
    appId: ANDROID_TEST_APP_ID,
  });
}

test("leaves the app from Library", async () => {
  await shownPage(appSession(), "Library");

  await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });

  await expect
    .poll(appState, { timeout: ELEMENT_TIMEOUT_MS })
    .not.toBe(RUNNING_IN_FOREGROUND);
});
