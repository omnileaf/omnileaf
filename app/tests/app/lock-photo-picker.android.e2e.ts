import { afterAll, beforeAll, expect, test } from "vitest";

import { ANDROID_TEST_MAIN_COMPONENT, adbShell } from "./android-settings.ts";
import {
  answerThePin,
  isAppLocked,
  setScreenLock,
  turnAppLockOff,
  turnAppLockOn,
} from "./app-lock.ts";
import { describeOnEmulator, openLibraryPage } from "./app-session.ts";
import { openFromTheLauncher } from "./icon-action-intent.ts";
import { pushFlatPage } from "./made-pages.ts";
import {
  openRecents,
  tapTheCardOnTheNativeScreen,
  waitForAppFocus,
  waitForLauncherFocus,
} from "./recents.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { pollUntil, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const STOPPED_APP = /mResumed=false mStopped=true/u;
const PICTURES = "/sdcard/Pictures/omnileaf-lock";
const PICTURE = { width: 600, height: 900 };
/** Google's Android images carry the picker under a name of their own. */
const PICTURE_IN_THE_PICKER = xpath(
  "//*[contains(@resource-id, 'providers.media.module:id/icon_thumbnail')]",
);
const ASK_FOR_A_PICTURE = `
  window.coverPicture = undefined;
  void window.__TAURI_INTERNALS__.invoke("pick_cover_picture").then(
    (pick) => { window.coverPicture = pick.kind; },
    () => { window.coverPicture = "failed"; },
  );
  return true;`;
const ANSWER = `return window.coverPicture ?? null;`;

describeOnEmulator("app lock and the photo picker", (appSession) => {
  let removeScreenLock: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    await pushFlatPage(PICTURES, PICTURE);
    await indexThePicture();
    removeScreenLock = await setScreenLock();
    await turnAppLockOn(appSession(), "immediately");
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await turnAppLockOff(appSession()).finally(removeScreenLock);
    await adbShell("rm", "-r", PICTURES);
    await indexThePicture();
  }, TEST_TIMEOUT_MS);

  /** The photo picker shows what Android's index of pictures holds. */
  async function indexThePicture(): Promise<void> {
    await adbShell(
      "am",
      "broadcast",
      "-a",
      "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
      "-d",
      `file://${PICTURES}/001.jpg`,
    );
  }

  /** Asks for a picture and acts on the picker once it shows one, as a person's touch can. */
  async function inThePicker(act: () => Promise<void>): Promise<void> {
    await openLibraryPage(appSession());
    await appSession().run(ASK_FOR_A_PICTURE);
    await appSession().inNativeContext(async () => {
      await appSession().waitFor(PICTURE_IN_THE_PICKER, SYSTEM_TIMEOUT_MS);
      await act();
    });
  }

  /** Android's photo picker lets the app show behind it, so only leaving both stops the app. */
  async function waitForTheAppToStop(): Promise<void> {
    await pollUntil(
      async () => {
        const app = await adbShell(
          "dumpsys",
          "activity",
          ANDROID_TEST_MAIN_COMPONENT,
        );
        return STOPPED_APP.test(app) ? true : undefined;
      },
      SYSTEM_TIMEOUT_MS,
      "the app to stop behind the photo picker",
    );
  }

  async function goHome(): Promise<void> {
    await adbShell("input", "keyevent", "HOME");
    await waitForLauncherFocus();
    await waitForTheAppToStop();
  }

  async function isPickerShown(): Promise<boolean> {
    const picture = await appSession().findWithin(PICTURE_IN_THE_PICKER, 0);
    return picture !== undefined;
  }

  async function answer(): Promise<unknown> {
    return pollUntil(
      async () => (await appSession().run(ANSWER)) ?? undefined,
      SYSTEM_TIMEOUT_MS,
      "the answer of the photo picker",
    );
  }

  test.each([
    {
      way: "a picture was picked",
      leave: async () => {
        await (await appSession().waitFor(PICTURE_IN_THE_PICKER)).click();
      },
      kind: "picked",
    },
    {
      way: "Back out of the picker",
      leave: async () => {
        await adbShell("input", "keyevent", "BACK");
      },
      kind: "cancelled",
    },
    {
      way: "Home and a return to the picker from recent apps",
      leave: async () => {
        await goHome();
        await openRecents();
        await tapTheCardOnTheNativeScreen(appSession(), isPickerShown);
        await (await appSession().waitFor(PICTURE_IN_THE_PICKER)).click();
      },
      kind: "picked",
    },
  ])(
    "asks for no PIN after $way",
    { timeout: TEST_TIMEOUT_MS },
    async ({ leave, kind }) => {
      await inThePicker(leave);

      await waitForAppFocus(true);
      expect(await isAppLocked(appSession())).toBe(false);
      expect(await answer()).toBe(kind);
    },
  );

  test(
    "asks for the PIN when the icon opens the app after Home in the picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await inThePicker(goHome);

      await openFromTheLauncher();

      await answerThePin(appSession());
      await waitForAppFocus(true);
      await followRestartedApp(appSession());
      await expect.poll(() => isAppLocked(appSession())).toBe(false);
    },
  );
});
