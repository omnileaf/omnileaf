import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { expect, test } from "vitest";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { hasTestShortcutLabels } from "./android-shortcuts.ts";
import {
  openSettingsPage,
  SHOWN_PATH,
  shownPage,
  describeOnEmulator,
} from "./app-session.ts";
import {
  chooseOnTheIcon,
  NEW_TASK,
  openFromTheLauncher,
} from "./icon-action-intent.ts";
import { isRecord } from "./json.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { waitUntilSavedOnThePhone } from "./saved-local-storage.ts";
import { pollUntil, xpath } from "./webdriver.ts";

const HOME_KEY = "KEYCODE_HOME";
const LAUNCHED_FROM_HISTORY = 0x00100000;
const ADB_TIMEOUT_MS = 30_000;
const PUBLISHED_TIMEOUT_MS = 30_000;
const RESTART_TIMEOUT_MS = 60_000;
const SHORTCUT_LABELS = [
  "Turn on Screenshot mode",
  "Continue reading",
  "Search the library",
];
const ON_LIBRARY_SEARCH = "return location.pathname === '/search';";
const TOLD_SCREENSHOT_MODE_CHANGED =
  "return [...document.querySelectorAll('[aria-live], [data-sonner-toast]')].some((element) => /Screenshot mode is (on|off)/.test(element.textContent));";
const SCREENSHOT_MODE_KEY = "omnileaf.screenshotMode";
const MAIN_NAVIGATION = xpath("//nav[@aria-label='Main']");
const TURNED_ON_NOTICE = xpath(
  "//li[@data-sonner-toast][.//*[normalize-space()='Screenshot mode is on']]",
);
const TURN_OFF = xpath(
  "//li[@data-sonner-toast]//button[normalize-space()='Turn off']",
);

const run = promisify(execFile);

describeOnEmulator("icon actions", (appSession) => {
  async function adb(args: readonly string[]): Promise<string> {
    const { stdout } = await run("adb", args, { timeout: ADB_TIMEOUT_MS });
    return stdout;
  }

  async function publishedShortcuts(): Promise<string> {
    return adb(["shell", "dumpsys", "shortcut"]);
  }

  function isSavedOff(saved: string | undefined): boolean {
    if (saved === undefined) {
      return false;
    }
    const settings: unknown = JSON.parse(saved);
    return (
      isRecord(settings) &&
      isRecord(settings.activity) &&
      settings.activity.kind === "off"
    );
  }

  async function turnScreenshotModeBackOff(): Promise<void> {
    await appSession().waitFor(TURNED_ON_NOTICE);
    await (await appSession().waitFor(TURN_OFF)).click();
    await waitUntilSavedOnThePhone(
      SCREENSHOT_MODE_KEY,
      isSavedOff,
      "Screenshot mode to be saved off on the phone",
    );
  }

  async function searchAfterAnyEarlierChoice(): Promise<void> {
    await appSession().waitFor(MAIN_NAVIGATION);
    await chooseOnTheIcon("searchLibrary");
    await appSession().waitUntil(ON_LIBRARY_SEARCH, "library search");
  }

  async function stopTheApp(): Promise<void> {
    await adb(["shell", "am", "force-stop", ANDROID_TEST_APP_ID]);
  }

  async function isRunning(): Promise<boolean> {
    const pids = await adb([
      "shell",
      "pidof",
      ANDROID_TEST_APP_ID,
      "||",
      "true",
    ]);
    return pids.trim() !== "";
  }

  /** Android keeps the task and the activity's saved state when it reclaims a backgrounded app's process, as it does when memory runs low. */
  async function reclaimTheAppInTheBackground(): Promise<void> {
    await adb(["shell", "input", "keyevent", HOME_KEY]);
    await pollUntil(
      async () => {
        await adb(["shell", "am", "kill", ANDROID_TEST_APP_ID]);
        return (await isRunning()) ? undefined : true;
      },
      RESTART_TIMEOUT_MS,
      "the app's process to be reclaimed",
    );
  }

  test("publishes Screenshot mode with its state, Continue reading and Search the library", async () => {
    await expect
      .poll(publishedShortcuts, { timeout: PUBLISHED_TIMEOUT_MS })
      .toSatisfy((dump: string) =>
        hasTestShortcutLabels(dump, SHORTCUT_LABELS),
      );
  });

  test("Search the library on the icon opens library search", async () => {
    await chooseOnTheIcon("searchLibrary");

    await appSession().waitUntil(ON_LIBRARY_SEARCH, "library search");

    expect(await appSession().run(SHOWN_PATH)).toBe("/search");
  });

  test("Screenshot mode on the icon turns it on and says so", async () => {
    await chooseOnTheIcon("screenshotMode");

    const notice = await (await appSession().waitFor(TURNED_ON_NOTICE)).text();
    await turnScreenshotModeBackOff();

    expect(notice).toContain("Turns off at");
  });

  test("reopening from Recents does not choose again the shortcut that first opened the app", async () => {
    await stopTheApp();

    await chooseOnTheIcon("screenshotMode", NEW_TASK | LAUNCHED_FROM_HISTORY);
    await followRestartedApp(appSession());
    await searchAfterAnyEarlierChoice();

    expect(await appSession().run(TOLD_SCREENSHOT_MODE_CHANGED)).toBe(false);
  });

  test("coming back after Android reclaimed the app does not choose again the shortcut that opened it", async () => {
    await stopTheApp();
    await chooseOnTheIcon("screenshotMode");
    await followRestartedApp(appSession());
    await turnScreenshotModeBackOff();

    await reclaimTheAppInTheBackground();
    await openFromTheLauncher();
    await followRestartedApp(appSession());
    await searchAfterAnyEarlierChoice();

    expect(await appSession().run(TOLD_SCREENSHOT_MODE_CHANGED)).toBe(false);
  });

  test("a shortcut chosen after Android reclaimed the app drops the page left", async () => {
    await openSettingsPage(appSession(), "Appearance");
    await reclaimTheAppInTheBackground();

    await chooseOnTheIcon("screenshotMode");
    await followRestartedApp(appSession());
    await turnScreenshotModeBackOff();

    expect(await shownPage(appSession(), "Library")).toBe("Library");
    expect(await appSession().run(SHOWN_PATH)).toBe("/");
  });

  test("coming back from the launcher after Android reclaimed the app keeps the page left", async () => {
    await openSettingsPage(appSession(), "Appearance");
    await reclaimTheAppInTheBackground();

    await openFromTheLauncher();
    await followRestartedApp(appSession());

    expect(await shownPage(appSession(), "Appearance")).toBe("Appearance");
  });
});
