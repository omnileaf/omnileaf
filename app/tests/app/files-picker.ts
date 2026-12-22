import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { capability } from "./app-under-test.ts";
import { type FinishedTest, hasFailed, TEST_RESULTS } from "./failed-screen.ts";
import { saveSimulatorLog } from "./simulator-log.ts";
import {
  type Locator,
  type Session,
  type WebElement,
  xpath,
} from "./webdriver.ts";

/** The Files picker runs in its own process, which a CI Simulator can take most of a minute to start the first time a picker is shown. */
export const PICKER_APPEARS_TIMEOUT_MS = 60_000;
export const PICKER_TIMEOUT_MS = 20_000;
export const LEFT_OPEN_TIMEOUT_MS = 1_000;
const LISTING_SETTLES_MS = 3_000;
const PICKER_LOG_WINDOW = "4m";
const PICKER_LOG_PROCESSES =
  'process == "Omnileaf" OR process == "runningboardd" OR process CONTAINS "DocumentManager" OR process BEGINSWITH[c] "fileprovider"';

export const RECENT_TAB = xpath(
  "//XCUIElementTypeButton[@name='Recent' or @name='Recents']",
);
const CANCEL_BUTTON = xpath("//XCUIElementTypeButton[@name='Cancel']");
const BROWSE_TAB = xpath("//XCUIElementTypeButton[@name='Browse']");
const ON_MY_DEVICE = xpath(
  "//*[self::XCUIElementTypeCell or self::XCUIElementTypeButton][@label='On My iPhone' or @label='On My iPad']",
);
const OPEN_BUTTON = xpath("//XCUIElementTypeButton[@name='Open']");

function folderCell(name: string): Locator {
  return xpath(`//XCUIElementTypeCell[starts-with(@name, '${name},')]`);
}

/** The picker can ignore a tap on Browse while it is still opening, and can list On My iPhone before the File Provider has indexed a new folder, so each look starts from Browse again. */
async function folderInOnMyDevice(
  session: Session,
  folder: Locator,
): Promise<WebElement | undefined> {
  await (await session.waitFor(BROWSE_TAB, PICKER_TIMEOUT_MS)).click();
  const onMyDevice = await session.findWithin(ON_MY_DEVICE, LISTING_SETTLES_MS);
  if (onMyDevice === undefined) {
    return undefined;
  }
  await onMyDevice.click();
  return session.findWithin(folder, LISTING_SETTLES_MS);
}

export async function pickFolderInOnMyDevice(
  session: Session,
  name: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(BROWSE_TAB, PICKER_APPEARS_TIMEOUT_MS);
    const folder = await session.pollOnPage(
      () => folderInOnMyDevice(session, folderCell(name)),
      PICKER_APPEARS_TIMEOUT_MS,
      `${name} in On My iPhone`,
    );
    await folder.click();
    await (await session.waitFor(OPEN_BUTTON, PICKER_TIMEOUT_MS)).click();
  });
}

export async function cancelPicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await (await session.waitFor(RECENT_TAB, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(CANCEL_BUTTON, PICKER_TIMEOUT_MS)).click();
  });
}

export async function closeAnyPicker(
  session: Session,
  timeoutMs: number,
): Promise<void> {
  await session.inNativeContext(async () => {
    const recentTab = await session.findWithin(RECENT_TAB, timeoutMs);
    if (recentTab === undefined) {
      return;
    }
    await recentTab.click();
    await (await session.waitFor(CANCEL_BUTTON, PICKER_TIMEOUT_MS)).click();
  });
}

/** Saved once a late picker has had its time to open, so the log covers how long its process took to start. */
async function savePickerLog(): Promise<void> {
  const file = join(TEST_RESULTS, "ios-files-picker.log");
  await saveSimulatorLog(
    {
      udid: capability("appium:udid"),
      last: PICKER_LOG_WINDOW,
      predicate: PICKER_LOG_PROCESSES,
    },
    file,
  ).catch((error: unknown) => writeFile(file, String(error)));
}

export async function closePickerLeftBy(
  session: Session,
  test: FinishedTest,
): Promise<void> {
  if (!hasFailed(test)) {
    await closeAnyPicker(session, LEFT_OPEN_TIMEOUT_MS);
    return;
  }
  try {
    await closeAnyPicker(session, PICKER_APPEARS_TIMEOUT_MS);
  } finally {
    await savePickerLog();
  }
}
