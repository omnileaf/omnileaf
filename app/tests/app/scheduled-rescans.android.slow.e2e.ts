import { execFile } from "node:child_process";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { afterAll, beforeAll, expect, test } from "vitest";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import {
  clickWhenShown,
  mainNavigationLink,
  openLibraryPage,
  settingsRow,
  describeOnEmulator,
} from "./app-session.ts";
import { createSampleLibrary } from "./sample-library.ts";
import { type Locator, xpath } from "./webdriver.ts";

const ADDED_SERIES = "Series Added While Saving Power";
const ADDED_BOOK = "Chapter 01";
const SAMPLE_PAGE = join("Sample Series 03", "Chapter 01", "001.png");
const PUSHED_PAGE = "/data/local/tmp/omnileaf-e2e-page.png";
const SCHEDULE_CHECK_EVERY_MS = 60_000;
const RESCAN_EVERY_MS = 5 * 60_000;
const CHECK_MARGIN_MS = 15_000;
const RESUME_TIMEOUT_MS = 2 * SCHEDULE_CHECK_EVERY_MS + CHECK_MARGIN_MS;
const ADB_TIMEOUT_MS = 30_000;
const READ_PAGE_EVERY_MS = 20_000;
const STAY_AWAKE_SETTING = "stay_on_while_plugged_in";
const TEST_TIMEOUT_MS = 15 * 60_000;
const SCHEDULES = { on: "Every day", off: "Off" } as const;
const RESCAN_FOLDERS_ROW =
  "//main//button[@aria-haspopup='dialog'][.//*[normalize-space()='Rescan folders']]";
const ADDED_SERIES_TITLE = xpath(
  `//main//*[normalize-space()='${ADDED_SERIES}']`,
);
const LIBRARY_PAGE = xpath("//main");

const run = promisify(execFile);

describeOnEmulator("scheduled rescans", (appSession) => {
  async function adbShell(command: string): Promise<void> {
    await run("adb", ["shell", command], { timeout: ADB_TIMEOUT_MS });
  }

  async function setBatterySaver(isOn: boolean): Promise<void> {
    await adbShell(`settings put global low_power ${isOn ? "1" : "0"}`);
  }

  function rescanFoldersRowSaying(schedule: string): string {
    return `${RESCAN_FOLDERS_ROW}[.//*[normalize-space()='${schedule}']]`;
  }

  function scheduleChoice(schedule: string): Locator {
    return xpath(
      `//*[@role='dialog']//*[@role='radio'][.//*[normalize-space()='${schedule}']]`,
    );
  }

  async function isRescanScheduled(schedule: string): Promise<boolean> {
    await appSession().waitFor(xpath(RESCAN_FOLDERS_ROW));
    const isScheduled = await appSession().run(
      `return document.evaluate(${JSON.stringify(`boolean(${rescanFoldersRowSaying(schedule)})`)}, document, null, XPathResult.BOOLEAN_TYPE, null).booleanValue;`,
    );
    return isScheduled === true;
  }

  async function openSection(name: string): Promise<void> {
    await clickWhenShown(appSession(), mainNavigationLink(name));
    await appSession().waitFor(
      xpath(`${mainNavigationLink(name).value}[@aria-current='page']`),
    );
  }

  async function turnScheduledChecks(isOn: boolean): Promise<void> {
    const schedule = isOn ? SCHEDULES.on : SCHEDULES.off;
    await openSection("Settings");
    await clickWhenShown(appSession(), settingsRow("Library"));
    if (!(await isRescanScheduled(schedule))) {
      await clickWhenShown(appSession(), xpath(RESCAN_FOLDERS_ROW));
      await clickWhenShown(appSession(), scheduleChoice(schedule));
    }
    await appSession().waitFor(xpath(rescanFoldersRowSaying(schedule)));
    await openLibraryPage(appSession());
  }

  async function removeAddedSeries(): Promise<void> {
    await adbShell(`run-as ${ANDROID_TEST_APP_ID} rm -rf "${ADDED_SERIES}"`);
  }

  /** The home folder is the app's own data folder, which only `run-as` can reach. */
  async function addOnePageBook(sample: string): Promise<void> {
    await run("adb", ["push", join(sample, SAMPLE_PAGE), PUSHED_PAGE], {
      timeout: ADB_TIMEOUT_MS,
    });
    const book = `${ADDED_SERIES}/${ADDED_BOOK}`;
    await adbShell(
      `run-as ${ANDROID_TEST_APP_ID} sh -c 'mkdir -p "${book}" && cat > "${book}/001.png"' < ${PUSHED_PAGE}`,
    );
  }

  /** Appium ends a session that goes quiet for a minute, which these reads also prevent. */
  async function libraryPageFor(durationMs: number): Promise<string[]> {
    const shown: string[] = [];
    const until = performance.now() + durationMs;
    while (performance.now() < until) {
      shown.push(await (await appSession().waitFor(LIBRARY_PAGE)).text());
      await delay(READ_PAGE_EVERY_MS);
    }
    return shown;
  }

  let stayAwakeBefore = "0";

  /** A locked phone sends the app to the background, and Android turns Battery Saver off while charging. */
  beforeAll(async () => {
    stayAwakeBefore = (
      await run(
        "adb",
        ["shell", "settings", "get", "global", STAY_AWAKE_SETTING],
        {
          timeout: ADB_TIMEOUT_MS,
        },
      )
    ).stdout.trim();
    await adbShell("svc power stayon true");
    await adbShell("dumpsys battery unplug");
    await setBatterySaver(false);
    await removeAddedSeries();
    await appSession().reload();
    await openLibraryPage(appSession());
  });

  afterAll(async () => {
    const steps = [
      () => setBatterySaver(false),
      () => adbShell("dumpsys battery reset"),
      () =>
        adbShell(
          `settings put global ${STAY_AWAKE_SETTING} ${stayAwakeBefore}`,
        ),
      () => adbShell(`rm -f ${PUSHED_PAGE}`),
      removeAddedSeries,
      () => turnScheduledChecks(false),
    ];
    const failures: unknown[] = [];
    for (const step of steps) {
      await step().catch((error: unknown) => {
        failures.push(error);
      });
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, "put the device back after the spec");
    }
  });

  test(
    "starts no scheduled rescan while Battery Saver is on and resumes once it's off",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const sample = await createSampleLibrary();
      try {
        await turnScheduledChecks(true);
        await libraryPageFor(SCHEDULE_CHECK_EVERY_MS + CHECK_MARGIN_MS);
        await setBatterySaver(true);
        await addOnePageBook(sample.folder);

        const whileSaving = await libraryPageFor(
          RESCAN_EVERY_MS + SCHEDULE_CHECK_EVERY_MS + CHECK_MARGIN_MS,
        );
        await setBatterySaver(false);
        const afterSaving = await (
          await appSession().waitFor(ADDED_SERIES_TITLE, RESUME_TIMEOUT_MS)
        ).text();

        expect(
          whileSaving.filter((page) => page.includes(ADDED_SERIES)),
        ).toEqual([]);
        expect(afterSaving).toBe(ADDED_SERIES);
      } finally {
        await sample.remove();
      }
    },
  );
});
