import { afterAll, beforeAll, test } from "vitest";

import { androidSetting } from "./android-settings.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  expectStillOn,
  mainNavigationLink,
  settingsRow,
  shownPage,
} from "./app-session.ts";

const LARGE_FONT = "1.3";
const DEFAULT_FONT = "1.0";
const MARKED_LARGE =
  "return document.documentElement.style.getPropertyValue('--system-font-scale') === '1.3'";
const MARKED_DEFAULT =
  "return document.documentElement.style.getPropertyValue('--system-font-scale') === '1'";

const fontScale = androidSetting("system", "font_scale");

describeOnEmulator("system font size", (appSession) => {
  let scaleBefore: string | undefined;

  beforeAll(async () => {
    scaleBefore = await fontScale.read();
  });

  afterAll(async () => {
    if (scaleBefore !== undefined) {
      await fontScale.restore(scaleBefore);
    }
  });

  test("marks the open page with Android's font size as it changes, with no restart", async () => {
    await clickWhenShown(appSession(), mainNavigationLink("Settings"));
    await clickWhenShown(appSession(), settingsRow("Accessibility"));
    await shownPage(appSession(), "Accessibility");
    await fontScale.put(DEFAULT_FONT);
    await appSession().waitUntil(
      MARKED_DEFAULT,
      "the page to start at the default font size",
    );
    const windowsBefore = await appSession().windows();

    await fontScale.put(LARGE_FONT);
    await appSession().waitUntil(
      MARKED_LARGE,
      "the page to follow the larger font size",
    );
    await fontScale.put(DEFAULT_FONT);
    await appSession().waitUntil(
      MARKED_DEFAULT,
      "the page to follow the font size back",
    );

    await expectStillOn(appSession(), windowsBefore, "Accessibility");
  });
});
