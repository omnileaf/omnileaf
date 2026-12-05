import { expect, test } from "vitest";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { mainNavigationLink, describeOnEmulator } from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import { pollUntil, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const NOTICE_TIMEOUT_MS = 60_000;
const LEAVE_SCREEN_TIMEOUT_MS = 30_000;
const STAYS_IN_THE_BACKGROUND = -1;
const IN_THE_BACKGROUND = 3;

const SETTINGS_LINK = mainNavigationLink("Settings");
const NEEDS_ATTENTION = xpath(
  "//main//button[@aria-haspopup='dialog'][.//*[normalize-space()='Needs attention']]",
);
const CHOOSE_IT_AGAIN = xpath(
  "//*[@role='dialog']//button[normalize-space()='Choose it again']",
);

describeOnEmulator("folder access lost", (appSession) => {
  async function isInBackground(): Promise<true | undefined> {
    const state = await appSession().runMobileCommand("queryAppState", {
      appId: ANDROID_TEST_APP_ID,
    });
    return state === IN_THE_BACKGROUND ? true : undefined;
  }

  async function putAppInTheBackgroundAndBack(): Promise<void> {
    await appSession().runMobileCommand("backgroundApp", {
      seconds: STAYS_IN_THE_BACKGROUND,
    });
    await pollUntil(
      isInBackground,
      LEAVE_SCREEN_TIMEOUT_MS,
      "the app in the background",
    );
    await appSession().runMobileCommand("activateApp", {
      appId: ANDROID_TEST_APP_ID,
    });
  }

  test(
    "lists a linked folder Android no longer lets Omnileaf open under Needs attention in Settings, with Choose it again",
    { timeout: TEST_TIMEOUT_MS },
    () =>
      withSampleLibraryOnDevice(async (sample) => {
        await addSampleLibraryFromFiles(appSession(), sample);
        await sample.moveAway();

        await putAppInTheBackgroundAndBack();

        await (await appSession().waitFor(SETTINGS_LINK)).click();
        await (
          await appSession().waitFor(NEEDS_ATTENTION, NOTICE_TIMEOUT_MS)
        ).click();

        await appSession().waitFor(
          xpath(
            `//*[@role='dialog']//*[normalize-space()='Omnileaf can’t open ${sample.name}']`,
          ),
        );
        const chooseAgain = await appSession().waitFor(CHOOSE_IT_AGAIN);
        expect(await chooseAgain.text()).toBe("Choose it again");
      }),
  );
});
