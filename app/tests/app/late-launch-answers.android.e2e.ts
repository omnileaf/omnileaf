import { expect, test } from "vitest";

import { describeOnEmulator, mainNavigationLink } from "./app-session.ts";
import { withLateAnswer } from "./late-answer.ts";
import { xpath } from "./webdriver.ts";

const LATE_BY_MS = 3_000;
const CRASH_SCREEN_APPEARS_WITHIN_MS = 3_000;
const REOPEN_PAGE = "setTimeout(() => location.reload()); return null;";
const CRASH_SCREEN = xpath(
  "//*[@data-prompt-title][normalize-space()='Something went wrong']",
);

describeOnEmulator("opening the app while Android is busy", (appSession) => {
  test.each([
    "app.omnileaf.RestoredRoutePlugin.openingPageShown",
    "app.omnileaf.RestoredRoutePlugin.savedRoute",
    "app.omnileaf.AppLockPlugin.rememberWords",
  ])("shows no crash screen when %s answers late", async (method) => {
    await withLateAnswer(method, LATE_BY_MS, async () => {
      await appSession().run(REOPEN_PAGE);
    });

    const crashScreen = await appSession().findWithin(
      CRASH_SCREEN,
      CRASH_SCREEN_APPEARS_WITHIN_MS,
    );

    expect(crashScreen).toBeUndefined();
    await appSession().waitFor(mainNavigationLink("Library"));
  });
});
