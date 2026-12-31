import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  ADD_FOLDER_BUTTON,
  clickWhenShown,
  openLibraryPage,
  openLibrarySettings,
} from "./app-session.ts";
import { capability } from "./app-under-test.ts";
import { type FinishedTest, hasFailed, TEST_RESULTS } from "./failed-screen.ts";
import { saveSimulatorLog } from "./simulator-log.ts";
import {
  type Locator,
  NotReadyError,
  pollUntil,
  type Session,
  type WebElement,
  xpath,
} from "./webdriver.ts";

/** iOS starts a new Files picker process for the first picker after each launch of the app, which has taken a CI Simulator 83 s, so this is about twice that. */
const PICKER_SERVICE_START_TIMEOUT_MS = 180_000;
export const PICKER_APPEARS_TIMEOUT_MS = 60_000;
export const PICKER_TIMEOUT_MS = 20_000;
export const LEFT_OPEN_TIMEOUT_MS = 1_000;
const WARM_APP_LAUNCH = join(TEST_RESULTS, "ios-files-picker-warm-for.txt");
const APP_LAUNCHED_AT_SCRIPT = "return performance.timeOrigin;";
const LISTING_SETTLES_MS = 3_000;
/** Long enough to reach back past a warm-up that waited its whole limit and the cleanup after it. */
const PICKER_LOG_WINDOW = "6m";
const PICKER_LOG_PROCESSES =
  'process == "Omnileaf" OR process == "runningboardd" OR process CONTAINS "DocumentManager" OR process BEGINSWITH[c] "fileprovider"';

export const RECENT_TAB = xpath(
  "//XCUIElementTypeButton[@name='Recent' or @name='Recents']",
);
export const READY_ADD_FOLDER_BUTTON = xpath(
  "//button[normalize-space()='Add a folder'][not(@disabled)]",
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

/** The picker can ignore a tap on Open too, while it is still going into the folder. */
async function closedByOpen(session: Session): Promise<true | undefined> {
  const open = await session.findWithin(OPEN_BUTTON, 0);
  if (open === undefined) {
    return true;
  }
  await open.clickUnlessStale();
  try {
    return await pollUntil(
      async () =>
        (await session.findWithin(OPEN_BUTTON, 0)) === undefined
          ? true
          : undefined,
      LISTING_SETTLES_MS,
      "the app behind the Files picker",
    );
  } catch (error) {
    if (error instanceof NotReadyError) {
      return undefined;
    }
    throw error;
  }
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
    await session.waitFor(OPEN_BUTTON, PICKER_TIMEOUT_MS);
    await session.pollOnPage(
      () => closedByOpen(session),
      PICKER_TIMEOUT_MS,
      "the app behind the Files picker",
    );
  });
}

/** Cancel is only on Recents, and the picker can ignore a tap on that tab too, so each look taps it again. */
async function cancelFromRecents(session: Session): Promise<void> {
  const cancel = await session.pollOnPage(
    async () => {
      await (await session.waitFor(RECENT_TAB, PICKER_TIMEOUT_MS)).click();
      return session.findWithin(CANCEL_BUTTON, LISTING_SETTLES_MS);
    },
    PICKER_TIMEOUT_MS,
    "Cancel in the Files picker",
  );
  await cancel.click();
}

export async function cancelPicker(session: Session): Promise<void> {
  await session.inNativeContext(() => cancelFromRecents(session));
}

async function openFirstPicker(
  session: Session,
  timeoutMs: number,
): Promise<void> {
  await openLibrarySettings(session);
  await clickWhenShown(session, ADD_FOLDER_BUTTON);
  const opened = await session.inNativeContext(() =>
    session.findWithin(RECENT_TAB, timeoutMs),
  );
  if (opened === undefined) {
    throw new Error(
      `the system's Files picker service did not start: no picker opened within ${String(timeoutMs)} ms of the tap on Add a folder`,
    );
  }
}

/** The picker's process lives as long as the app that opened it, so one warm-up serves every spec file until the app relaunches. */
export async function warmUpFilesPicker(
  session: Session,
  timeoutMs = PICKER_SERVICE_START_TIMEOUT_MS,
  warmLaunchFile = WARM_APP_LAUNCH,
): Promise<void> {
  const launch = String(await session.run(APP_LAUNCHED_AT_SCRIPT));
  const warmLaunch = await readFile(warmLaunchFile, "utf8").catch(() => "");
  if (warmLaunch === launch) {
    return;
  }
  const startedAt = performance.now();
  await openFirstPicker(session, timeoutMs);
  const openedAfterMs = performance.now() - startedAt;
  await cancelPicker(session);
  await session.waitFor(READY_ADD_FOLDER_BUTTON);
  await openLibraryPage(session);
  await writeFile(warmLaunchFile, launch);
  console.info(
    `Warmed up the Files picker: open after ${openedAfterMs.toFixed(0)} ms, ${(performance.now() - startedAt).toFixed(0)} ms in all`,
  );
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
    await cancelFromRecents(session);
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
