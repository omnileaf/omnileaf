import { expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import { bringAppBack } from "./app-in-background.ts";
import {
  clickRowOfPage,
  describeOnEmulator,
  openSettingsPage,
  shownPage,
} from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import { waitForAppFocus } from "./recents.ts";
import { ELEMENT_TIMEOUT_MS, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const SCAN_TIMEOUT_MS = 60_000;
const FOLDER_TYPE = "vnd.android.document/directory";
const FOCUSED_PACKAGE = /mCurrentFocus=Window\{\S+ \S+ ([\w.]+)\//;
const SYSTEM_CHOOSER = "android";
const HANDLER_COMPONENT = /^\s*([\w.]+)\/[\w.$]+\s*$/;

describeOnEmulator("a linked folder that looks empty", (appSession) => {
  async function folderViewPackage(): Promise<string> {
    const resolved = await adbShell(
      "cmd",
      "package",
      "resolve-activity",
      "--brief",
      "-a",
      "android.intent.action.VIEW",
      "-t",
      FOLDER_TYPE,
    );
    const handler = HANDLER_COMPONENT.exec(resolved.split("\n").at(-1) ?? "");
    if (handler?.[1] === undefined) {
      throw new Error(`read no app for folders from "${resolved}"`);
    }
    return handler[1];
  }

  async function focusedPackage(): Promise<string> {
    const windows = await adbShell("dumpsys", "window", "displays");
    return FOCUSED_PACKAGE.exec(windows)?.[1] ?? "";
  }

  test(
    "shows the folder in the system's Files app from its card",
    { timeout: TEST_TIMEOUT_MS },
    () =>
      withSampleLibraryOnDevice(async (sample) => {
        const files = await folderViewPackage();
        expect(files).not.toBe(SYSTEM_CHOOSER);
        await addSampleLibraryFromFiles(appSession(), sample);
        await sample.empty();
        await openSettingsPage(appSession(), "Library");

        await clickRowOfPage(
          appSession(),
          xpath(`//main//button[@aria-label='Rescan ${sample.name}']`),
        );
        await appSession().waitFor(
          xpath(`//main//h3[normalize-space()='${sample.name} looks empty']`),
          SCAN_TIMEOUT_MS,
        );
        await clickRowOfPage(
          appSession(),
          xpath(
            `//main//button[@aria-label='Show the folder, ${sample.name}']`,
          ),
        );

        try {
          await expect
            .poll(focusedPackage, { timeout: ELEMENT_TIMEOUT_MS })
            .toBe(files);
        } finally {
          await bringAppBack(appSession());
        }
        await waitForAppFocus(true);
        expect(await shownPage(appSession(), "Library")).toBe("Library");
      }),
  );
});
