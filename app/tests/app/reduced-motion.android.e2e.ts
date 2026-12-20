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

const ANIMATIONS_REMOVED = "0";
const ANIMATIONS_KEPT = "1";
const MOTION_REMOVED =
  "return document.documentElement.dataset.systemMotion === 'removed'";
const MOTION_KEPT =
  "return document.documentElement.dataset.systemMotion === 'kept'";

const animatorDurationScale = androidSetting(
  "global",
  "animator_duration_scale",
);

describeOnEmulator("remove animations", (appSession) => {
  let scaleBefore: string | undefined;

  beforeAll(async () => {
    scaleBefore = await animatorDurationScale.read();
  });

  afterAll(async () => {
    if (scaleBefore !== undefined) {
      await animatorDurationScale.restore(scaleBefore);
    }
  });

  test("stops the open page's motion in place when Android's Remove animations turns on, and gives it back when it turns off", async () => {
    await clickWhenShown(appSession(), mainNavigationLink("Settings"));
    await clickWhenShown(appSession(), settingsRow("Accessibility"));
    await shownPage(appSession(), "Accessibility");
    await animatorDurationScale.put(ANIMATIONS_KEPT);
    await appSession().waitUntil(MOTION_KEPT, "the page to start with motion");
    const windowsBefore = await appSession().windows();

    await animatorDurationScale.put(ANIMATIONS_REMOVED);
    await appSession().waitUntil(MOTION_REMOVED, "the page's motion to stop");
    await animatorDurationScale.put(ANIMATIONS_KEPT);
    await appSession().waitUntil(MOTION_KEPT, "the page's motion to come back");

    await expectStillOn(appSession(), windowsBefore, "Accessibility");
  });
});
