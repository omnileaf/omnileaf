import { expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openSettingsPage,
  settingsRow,
  shownPage,
} from "./app-session.ts";
import { ELEMENT_TIMEOUT_MS, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const VIEW_DOWNLOADS = "android.intent.action.VIEW_DOWNLOADS";
const FOCUSED_WINDOW = /mCurrentFocus=Window\{[^}]*\}/;
const HANDLER_COMPONENT = /^\s*([\w.]+)\/[\w.$]+\s*$/;
const SAVE_AS_A_FILE = xpath(
  "//main//button[starts-with(normalize-space(), 'Save as a file')]",
);
const SHOW_THE_FOLDER = xpath(
  "//li[.//*[normalize-space()='Report saved']]//button[normalize-space()='Show the folder']",
);

describeOnEmulator("a saved problem report", (appSession) => {
  async function downloadsViewPackage(): Promise<string> {
    const resolved = await adbShell(
      "cmd",
      "package",
      "resolve-activity",
      "--brief",
      "-a",
      VIEW_DOWNLOADS,
    );
    const handler = HANDLER_COMPONENT.exec(resolved.split("\n").at(-1) ?? "");
    if (handler?.[1] === undefined) {
      throw new Error(`read no app for Downloads from "${resolved}"`);
    }
    return handler[1];
  }

  async function focusedWindow(): Promise<string> {
    const windows = await adbShell("dumpsys", "window", "displays");
    return FOCUSED_WINDOW.exec(windows)?.[0] ?? "";
  }

  test("shows the Downloads folder it was saved to", async () => {
    const downloads = await downloadsViewPackage();
    await openSettingsPage(appSession(), "About");
    await clickWhenShown(appSession(), settingsRow("Report a problem"));
    await shownPage(appSession(), "Report a problem");

    await clickWhenShown(appSession(), SAVE_AS_A_FILE);
    await clickWhenShown(appSession(), SHOW_THE_FOLDER);

    try {
      await expect
        .poll(focusedWindow, { timeout: ELEMENT_TIMEOUT_MS })
        .toContain(` ${downloads}/`);
    } finally {
      await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
    }
    expect(await shownPage(appSession(), "Report a problem")).toBe(
      "Report a problem",
    );
  });
});
