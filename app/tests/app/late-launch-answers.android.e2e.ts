import { expect, test } from "vitest";

import {
  clickRowOfPage,
  describeOnEmulator,
  mainNavigationLink,
  openLibraryPage,
  openSettingsPage,
  settingsRow,
  shownPage,
} from "./app-session.ts";
import { withLateAnswer } from "./late-answer.ts";
import { xpath } from "./webdriver.ts";

const LATE_BY_MS = 3_000;
const CRASH_SCREEN_APPEARS_WITHIN_MS = 3_000;
/** Whatever the page asks Android while this one is held waits behind it, so every later launch call answers late too. */
const LAYOUTS_FIRST_CALL = "app.omnileaf.SystemBarsPlugin.rememberedTheme";
const CRASH_SCREEN = xpath(
  "//*[@data-prompt-title][normalize-space()='Something went wrong']",
);

describeOnEmulator("opening the app while Android is busy", (appSession) => {
  test.each([
    "app.omnileaf.RestoredRoutePlugin.openingPageShown",
    "app.omnileaf.RestoredRoutePlugin.savedRoute",
    "app.omnileaf.AppLockPlugin.rememberWords",
    "app.omnileaf.NotificationsPlugin.rememberBackupWords",
    LAYOUTS_FIRST_CALL,
  ])("shows no crash screen when %s answers late", async (method) => {
    await withLateAnswer(method, LATE_BY_MS, () => appSession().reload());

    const crashScreen = await appSession().findWithin(
      CRASH_SCREEN,
      CRASH_SCREEN_APPEARS_WITHIN_MS,
    );

    expect(crashScreen).toBeUndefined();
    await appSession().waitFor(mainNavigationLink("Library"));
  });

  test.each([
    ["App lock", "app.omnileaf.AppLockPlugin.read"],
    ["Permissions", "app.omnileaf.NotificationsPlugin.access"],
  ])("opens on %s when %s answers late", async (title, method) => {
    await openLibraryPage(appSession());
    await openSettingsPage(appSession(), "Privacy and security");
    await clickRowOfPage(appSession(), settingsRow(title));
    await shownPage(appSession(), title);

    await withLateAnswer(method, LATE_BY_MS, () => appSession().reload());

    const crashScreen = await appSession().findWithin(
      CRASH_SCREEN,
      CRASH_SCREEN_APPEARS_WITHIN_MS,
    );
    expect(crashScreen).toBeUndefined();
    await shownPage(appSession(), title);
  });
});
