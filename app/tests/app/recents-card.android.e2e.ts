import { setTimeout as delay } from "node:timers/promises";

import {
  afterAll,
  afterEach,
  beforeAll,
  expect,
  onTestFinished,
  test,
} from "vitest";

import { withoutKeptActivities } from "./always-finish.ts";
import {
  ANDROID_MAIN_ACTIVITY,
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
  androidSetting,
} from "./android-settings.ts";
import {
  chooseLockAfter,
  setScreenLock,
  turnAppLockOff,
  turnAppLockOn,
} from "./app-lock.ts";
import {
  ADD_FOLDER_BUTTON,
  clickRowOfPage,
  describeOnEmulator,
  openLibraryPage,
  openLibrarySettings,
} from "./app-session.ts";
import {
  cancelFilesPicker,
  useSampleLibraryFromFiles,
} from "./files-sample-library.ts";
import {
  cardPlainness,
  isAppFocused,
  isPageCovered,
  openRecents,
  stillScreen,
  tapTheCard,
  waitForAppFocus,
} from "./recents.ts";
import { chooseOnTheIcon } from "./icon-action-intent.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { closeSettings, useSettingsBesideTheApp } from "./split-screen.ts";
import { pollUntil, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const SYSTEM_TIMEOUT_MS = 30_000;
/** Lets a test leave the app for the home screen without a PIN to answer on the way back. */
const LOCKS_LATER = "thirtyMinutes";
/** Longer than Android takes to close the screen of an app that has been left. */
const NO_SCREEN_MS = 2000;
const PLAIN = 1;
const DRAWN = 0.9;
const ANIMATED = "1";
const SIDEWAYS = "1";
const TURNED_BY_HAND = "0";
const APP_DETAILS = "android.settings.APPLICATION_DETAILS_SETTINGS";
const APP_PACKAGE = `package:${ANDROID_TEST_APP_ID}`;
const SETTINGS_APP = "com.android.settings";
const LEFT_THE_FRONT = "wm_on_top_resumed_lost_called";
const LOCK_COVERS =
  'return window.__TAURI_INTERNALS__.invoke("app_lock_covering");';
const screenshotMode = (on: boolean): string =>
  `return window.__TAURI_INTERNALS__.invoke("set_screenshot_mode", { on: ${String(on)} }).then(() => true);`;
const LIBRARY_HEADING = xpath("//main//h1[normalize-space()='Library']");
const SEARCH_FIELD = xpath("//input[@type='search']");

const turnsWithThePhone = androidSetting("system", "accelerometer_rotation");
const turnedTo = androidSetting("system", "user_rotation");
const animationScales = [
  "window_animation_scale",
  "transition_animation_scale",
  "animator_duration_scale",
].map((name) => androidSetting("global", name));

/** Android hands the app the focus between the closing panel and recent apps only while both are animated. */
async function animateTheSystem(): Promise<void> {
  for (const scale of animationScales) {
    const before = await scale.read();
    onTestFinished(() => scale.restore(before));
    await scale.put(ANIMATED);
  }
}

describeOnEmulator("the recent apps card with app lock on", (appSession) => {
  let removeScreenLock: (() => Promise<void>) | undefined;

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await openRecentsForTheFirstTime();
    removeScreenLock = await setScreenLock();
    await turnAppLockOn(appSession(), LOCKS_LATER);
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await turnAppLockOff(appSession()).finally(removeScreenLock);
  }, TEST_TIMEOUT_MS);

  afterEach(comeBack);

  async function press(key: string): Promise<void> {
    await adbShell("input", "keyevent", key);
  }

  /** Asks more than once, and never waits on one start, since another app still opening can hold it up or take the front straight after. */
  async function comeBack(): Promise<void> {
    await adbShell("cmd", "statusbar", "collapse");
    await pollUntil(
      async () => {
        if (await isAppFocused()) {
          return true;
        }
        await adbShell("am", "start", "-n", ANDROID_TEST_MAIN_COMPONENT);
        return undefined;
      },
      SYSTEM_TIMEOUT_MS,
      "the app in use",
    );
  }

  /** Pressing Recents twice switches to this app, which opens anew in several steps since Android has stopped it. */
  async function leaveAnotherAppInRecents(): Promise<void> {
    await adbShell("am", "start", "-W", "-a", APP_DETAILS, "-d", APP_PACKAGE);
    await waitForAppFocus(false);
    await comeBack();
    await adbShell("am", "force-stop", SETTINGS_APP);
  }

  /** Android's launcher can leave the card half off a small screen the first time recent apps opens after a start. */
  async function openRecentsForTheFirstTime(): Promise<void> {
    await openRecents();
    await comeBack();
  }

  /** Checks what the reader sees as well as what the app holds, since a cover that stayed would leave the page running unseen. */
  async function expectThePageShown(): Promise<void> {
    await waitForAppFocus(true);
    expect(await appSession().run(LOCK_COVERS)).toBe(false);
    expect(await isPageCovered()).toBe(false);
    await openLibraryPage(appSession());
    await appSession().waitFor(LIBRARY_HEADING);
    expect(await cardPlainness()).toBeLessThan(DRAWN);
  }

  test.each(["immediately", "oneMinute", "thirtyMinutes"] as const)(
    "is plain when opened from the app that locks after %s, and asks for no PIN on the way back",
    { timeout: TEST_TIMEOUT_MS },
    async (lockAfter) => {
      onTestFinished(() => chooseLockAfter(appSession(), LOCKS_LATER));
      await chooseLockAfter(appSession(), lockAfter);

      expect(await openRecents()).toBe(PLAIN);

      await tapTheCard();
      await expectThePageShown();
    },
  );

  test.each(["notifications", "settings"] as const)(
    "is plain when opened over the panel of %s, and gives the page back",
    { timeout: TEST_TIMEOUT_MS },
    async (panel) => {
      await animateTheSystem();
      await adbShell("cmd", "statusbar", `expand-${panel}`);
      await waitForAppFocus(false);
      await stillScreen();

      expect(await openRecents()).toBe(PLAIN);

      await tapTheCard();
      await expectThePageShown();
    },
  );

  test(
    "is plain in Screenshot mode too",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      onTestFinished(async () => {
        await comeBack();
        await appSession().run(screenshotMode(false));
      });
      await appSession().run(screenshotMode(true));

      expect(await openRecents()).toBe(PLAIN);
    },
  );

  test(
    "shows the library again once app lock is turned off behind it",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      onTestFinished(async () => {
        await comeBack();
        await turnAppLockOn(appSession(), LOCKS_LATER);
      });
      expect(await openRecents()).toBe(PLAIN);

      await turnAppLockOff(appSession());

      expect(await isPageCovered()).toBe(false);
      expect(await cardPlainness()).toBeLessThan(DRAWN);
      await tapTheCard();
      await expectThePageShown();
      expect(await openRecents()).toBeLessThan(DRAWN);
    },
  );

  test.each(["BACK", "APP_SWITCH"])(
    "gives the page back when %s closes recent apps with another app in them",
    { timeout: TEST_TIMEOUT_MS },
    async (key) => {
      await leaveAnotherAppInRecents();
      expect(await openRecents()).toBe(PLAIN);

      await press(key);

      await stillScreen();
      await comeBack();
      await expectThePageShown();
    },
  );

  test(
    "gives the page back after the phone is turned in recent apps",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const turnsBefore = await turnsWithThePhone.read();
      const turnedBefore = await turnedTo.read();
      onTestFinished(async () => {
        await turnedTo.restore(turnedBefore);
        await turnsWithThePhone.restore(turnsBefore);
      });
      await turnsWithThePhone.put(TURNED_BY_HAND);
      expect(await openRecents()).toBe(PLAIN);

      await turnedTo.put(SIDEWAYS);

      expect(await cardPlainness()).toBe(PLAIN);
      await comeBack();
      await expectThePageShown();
    },
  );

  test(
    "covers the page behind the system's picker until it is left",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openLibrarySettings(appSession());
      await clickRowOfPage(appSession(), ADD_FOLDER_BUTTON);
      await waitForAppFocus(false);
      expect(await isPageCovered()).toBe(true);

      await cancelFilesPicker(appSession());

      await expectThePageShown();
    },
  );

  test(
    "gives the page back on a screen Android closed and built again",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withoutKeptActivities(async () => {
        expect(await openRecents()).toBe(PLAIN);
        await press("HOME");
        await delay(NO_SCREEN_MS);
        await comeBack();
      });
      await showTheOnlyPage();

      await expectThePageShown();
      expect(await openRecents()).toBe(PLAIN);
    },
  );

  async function showTheOnlyPage(): Promise<void> {
    await followRestartedApp(appSession());
    const [page, ...others] = await appSession().windows();
    if (page === undefined || others.length > 0) {
      throw new Error("the reopened app shows other than one page");
    }
    await appSession().switchToWindow(page);
    await appSession().waitForAppPage(SYSTEM_TIMEOUT_MS);
  }

  async function timesLeftTheFront(): Promise<number> {
    const events = await adbShell(
      `logcat -b events -d -s ${LEFT_THE_FRONT} | grep -c ${ANDROID_MAIN_ACTIVITY} || true`,
    );
    return Number(events);
  }

  /** Android's log keeps every time the page left the front, so a cover too short to catch shows here. */
  async function expectNeverCovered(use: () => Promise<void>): Promise<void> {
    const before = await timesLeftTheFront();
    await use();
    expect(await isPageCovered()).toBe(false);
    expect(await timesLeftTheFront()).toBe(before);
  }

  test("leaves the page in view under the notification shade", async () => {
    await expectNeverCovered(async () => {
      await adbShell("cmd", "statusbar", "expand-notifications");
      await waitForAppFocus(false);
    });
  });

  test("leaves the page in view under the volume panel", async () => {
    await expectNeverCovered(async () => {
      await press("VOLUME_DOWN");
      await press("VOLUME_UP");
    });
  });

  test("leaves the page in view beside the keyboard", async () => {
    await chooseOnTheIcon("searchLibrary");
    const field = await appSession().waitFor(SEARCH_FIELD);
    onTestFinished(async () => {
      await appSession().runMobileCommand("hideKeyboard", {});
    });

    await expectNeverCovered(async () => {
      await field.click();
      await pollUntil(
        async () =>
          (await appSession().runMobileCommand("isKeyboardShown", {})) === true
            ? true
            : undefined,
        SYSTEM_TIMEOUT_MS,
        "the keyboard",
      );
    });
  });

  test(
    "leaves the page in view beside another app in use",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      onTestFinished(closeSettings);

      await useSettingsBesideTheApp();

      expect(await isPageCovered()).toBe(false);
    },
  );
});
