import { setTimeout as delay } from "node:timers/promises";

import { afterAll, expect, test } from "vitest";

import { withoutKeptActivities } from "./always-finish.ts";
import { openLibrarySettings } from "./android-home-fixture.ts";
import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import { bringAppBack } from "./app-in-background.ts";
import {
  ADD_FOLDER_BUTTON,
  clickRowOfPage,
  describeOnEmulator,
  openLibraryPage,
} from "./app-session.ts";
import {
  BOOKS_TO_SCAN,
  folderScans,
  pushBooksToScan,
} from "./books-to-scan.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  pickOnTheNativeScreen,
  pickSampleLibrary,
  useSampleLibraryFromFiles,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import { followRestartedApp, waitForAnAppPage } from "./restarted-app.ts";
import {
  pageCounterAt,
  readSampleBookToPage,
  sampleBookLink,
  showSampleSeries,
} from "./sample-book.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const HOME_KEY = 3;
const SAVED_PAGE = 3;
const CLOSE_TIMEOUT_MS = 30_000;
const SCAN_TIMEOUT_MS = 180_000;
const TEST_TIMEOUT_MS = 5 * 60_000;
const NO_SCREEN_MS = 2_000;
const LIBRARY_HEADING = xpath("//main//h1[normalize-space()='Library']");
const LIVE_SCREEN = new RegExp(`Hist .*${ANDROID_TEST_MAIN_COMPONENT}`, "u");
const READ_FOLDERS = `return window.__TAURI_INTERNALS__.invoke("library_folders", { after: null }).then(({ folders }) => folders.map(({ name }) => name));`;

function processId(): Promise<string> {
  return adbShell(`pidof ${ANDROID_TEST_APP_ID} || true`);
}

async function press(session: Session, keycode: number): Promise<void> {
  await session.runMobileCommand("pressKey", { keycode });
}

async function goBackFromTheBook(session: Session): Promise<void> {
  await press(session, BACK_KEY);
  await press(session, BACK_KEY);
  await session.waitFor(LIBRARY_HEADING);
}

/** Leaves from the first page, where Back closes the app's only screen for good. */
async function closeTheScreen(session: Session): Promise<void> {
  await openLibraryPage(session);
  await session.waitFor(LIBRARY_HEADING);
  await press(session, BACK_KEY);
  await pollUntil(
    async () =>
      LIVE_SCREEN.test(await adbShell("dumpsys", "activity", "activities"))
        ? undefined
        : true,
    CLOSE_TIMEOUT_MS,
    "the app's screen to close",
  );
}

async function reopen(session: Session): Promise<void> {
  await bringAppBack(session);
  await followRestartedApp(session);
  const [page, ...others] = await session.windows();
  if (page === undefined || others.length > 0) {
    throw new Error("the reopened app shows other than one page");
  }
  await session.switchToWindow(page);
  await session.waitForAppPage(CLOSE_TIMEOUT_MS);
}

async function finishedScan(session: Session): Promise<string> {
  return pollUntil(
    async () => {
      const scans = await folderScans(session);
      return scans.includes('"running"') ? undefined : scans;
    },
    SCAN_TIMEOUT_MS,
    "the scan to finish",
  );
}

describeOnEmulator("a closed screen", (appSession) => {
  let books: DocumentsFixture | undefined;

  useSampleLibraryFromFiles(appSession);

  afterAll(async () => {
    await books?.remove();
  });

  test(
    "keeps the app running and the page reached in a book",
    async () => {
      await readSampleBookToPage(appSession(), SAVED_PAGE);
      const before = await processId();
      await goBackFromTheBook(appSession());

      await closeTheScreen(appSession());
      await delay(NO_SCREEN_MS);
      const after = await processId();
      await reopen(appSession());
      await showSampleSeries(appSession());
      await (await appSession().waitFor(sampleBookLink(1))).click();
      await appSession().waitFor(pageCounterAt(SAVED_PAGE));
      await goBackFromTheBook(appSession());

      expect(after).toBe(before);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "lets a folder scan read every book",
    async () => {
      books = await createDocumentsFixture("Omnileaf E2E");
      const name = await pushBooksToScan(books);
      await openLibrarySettings(appSession());
      await clickRowOfPage(appSession(), ADD_FOLDER_BUTTON);
      await pickSampleLibrary(appSession(), { name, parent: books.name });
      const scanning = await pollUntil(
        async () => {
          const scans = await folderScans(appSession());
          return scans.includes('"running"') ? scans : undefined;
        },
        SCAN_TIMEOUT_MS,
        "the scan to start",
      );

      await closeTheScreen(appSession());
      await delay(NO_SCREEN_MS);
      await reopen(appSession());
      const reopened = await folderScans(appSession());
      const scanned = await finishedScan(appSession());

      expect(scanning).toContain('"running"');
      expect(reopened).not.toBe("[]");
      expect(scanned).toContain(`"books":${String(BOOKS_TO_SCAN)}`);
      expect(scanned).toContain('"unreadableBooks":0');
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "comes back to the page it was left on",
    async () => {
      await openLibrarySettings(appSession());
      await appSession().waitFor(ADD_FOLDER_BUTTON);
      const before = await processId();

      const after = await withoutKeptActivities(async () => {
        await press(appSession(), HOME_KEY);
        await delay(NO_SCREEN_MS);
        const left = await processId();
        await reopen(appSession());
        return left;
      });
      await appSession().waitFor(ADD_FOLDER_BUTTON);

      expect(after).toBe(before);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "adds the folder picked once Android has closed the screen behind the picker",
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await openLibrarySettings(appSession());
        const before = await processId();

        await withoutKeptActivities(async () => {
          await clickRowOfPage(appSession(), ADD_FOLDER_BUTTON);
          await delay(NO_SCREEN_MS);
          await appSession().inNativeContext(async () => {
            await pickOnTheNativeScreen(appSession(), sample);
            await waitForAnAppPage(appSession());
          });
          await reopen(appSession());
        });
        await finishedScan(appSession());

        expect(await processId()).toBe(before);
        expect(await appSession().run(READ_FOLDERS)).toContain(sample.name);
      });
    },
    TEST_TIMEOUT_MS,
  );
});
