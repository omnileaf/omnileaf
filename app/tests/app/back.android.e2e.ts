import { setTimeout as delay } from "node:timers/promises";

import { afterAll, beforeAll, expect, test } from "vitest";

import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import {
  clickWhenShown,
  mainNavigationLink,
  openSettingsPage,
  shownPage,
  useAppSession,
} from "./app-session.ts";
import { followRecreatedScreen } from "./recreated-screen.ts";

const BACK_KEY = 4;
const RIGHT_TO_LEFT_LANGUAGE = "ar";
const BUSY_MS = 3_000;
/** Begins once the script has answered, so the driver is free to press Back while the page is busy. */
const KEEP_THE_PAGE_BUSY = `setTimeout(() => {
  const until = performance.now() + ${String(BUSY_MS)};
  while (performance.now() < until) {}
}, 50);
return true;`;

const appSession = useAppSession();

let appLanguagesBefore: string | undefined;

beforeAll(async () => {
  appLanguagesBefore = await appLanguages();
});

afterAll(async () => {
  if (appLanguagesBefore !== undefined) {
    await setAppLanguages(appLanguagesBefore);
  }
});

async function pressBack(): Promise<void> {
  await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
}

async function localeCommand(...args: readonly string[]): Promise<string> {
  return adbShell("cmd", "locale", ...args);
}

async function appLanguages(): Promise<string> {
  const listed = await localeCommand("get-app-locales", ANDROID_TEST_APP_ID);
  return /\[(.*)\]/.exec(listed)?.[1] ?? "";
}

async function setAppLanguages(languages: string): Promise<void> {
  await localeCommand(
    "set-app-locales",
    ANDROID_TEST_APP_ID,
    ...(languages === "" ? [] : ["--locales", languages]),
  );
}

/** Android recreates the activity, with a new web view, when an app language turns the layout right to left. */
async function recreateTheScreenWithAppLanguages(
  languages: string,
): Promise<void> {
  await followRecreatedScreen(appSession(), () => setAppLanguages(languages));
}

test("goes up from a Settings page to Settings and then to Library", async () => {
  await openSettingsPage(appSession(), "Appearance");

  await pressBack();
  const upOneLevel = await shownPage(appSession(), "Settings");
  await pressBack();
  const upTwoLevels = await shownPage(appSession(), "Library");

  expect([upOneLevel, upTwoLevels]).toEqual(["Settings", "Library"]);
});

test("goes back a page, not out of the app, when Back is pressed while the page is busy", async () => {
  await openSettingsPage(appSession(), "Appearance");
  await appSession().run(KEEP_THE_PAGE_BUSY);

  await adbShell("input", "keyevent", String(BACK_KEY));
  await delay(BUSY_MS);

  expect(await shownPage(appSession(), "Settings")).toBe("Settings");
});

test("goes back to Library from a section opened after another", async () => {
  await clickWhenShown(appSession(), mainNavigationLink("Browse"));
  await clickWhenShown(appSession(), mainNavigationLink("History"));
  await shownPage(appSession(), "History");

  await pressBack();

  expect(await shownPage(appSession(), "Library")).toBe("Library");
});

test("keeps back inside the app after Android recreates the activity", async () => {
  await recreateTheScreenWithAppLanguages(RIGHT_TO_LEFT_LANGUAGE);
  await recreateTheScreenWithAppLanguages(appLanguagesBefore ?? "");
  await openSettingsPage(appSession(), "About");

  await pressBack();

  expect(await shownPage(appSession(), "Settings")).toBe("Settings");
});
