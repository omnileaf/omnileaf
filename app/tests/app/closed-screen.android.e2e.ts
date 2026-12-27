import { setTimeout as delay } from "node:timers/promises";

import { afterAll, expect, onTestFinished, test } from "vitest";

import { withoutKeptActivities } from "./always-finish.ts";
import { openLibrarySettings } from "./android-home-fixture.ts";
import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
  androidSetting,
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
import { showTheOnlyPage, waitForAnAppPage } from "./restarted-app.ts";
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
const FOLLOW_TIMEOUT_MS = 10_000;
const CALLS_AT_ONCE = 24;
const SLOW_CLOSE_MS = 2_000;
const SLOW_CLOSE = `${ANDROID_TEST_APP_ID}/app.omnileaf.SlowCloseReceiver`;
/** What `am broadcast` prints once a receiver has answered with `RESULT_OK`. */
const BROADCAST_TAKEN = "result=-1";
const LIBRARY_HEADING = xpath("//main//h1[normalize-space()='Library']");
const ROUNDS = 3;
const HELD_SCREENS = /\bActivities:\s+(\d+)/u;
/** Tauri's plugins keep the first screen, which they were made with, beside the one that shows. */
const HELD_AFTER_ANY_ROUND = { screens: 2, pages: 2 };
/** A scan that has recorded its first books and not its last. */
const HALFWAY = /"stage":"reading","scanned":[1-9]/u;
const HELD_PAGES = /\bWebViews:\s+(\d+)/u;
const LIBRARY = "library.sqlite";
const HIDDEN_LIBRARY = "hidden-library";
const LIBRARY_PROBLEM = xpath(
  "//*[normalize-space()='Your library couldn’t be opened']",
);
const LIVE_SCREENS = new RegExp(`Hist .*${ANDROID_TEST_MAIN_COMPONENT}`, "gu");
const SLOW_TRANSITIONS = "10";
const ANIMATIONS_KEPT = "1";
const ANIMATIONS_REMOVED = "0";
const SYSTEM_MOTION =
  "return document.documentElement.dataset.systemMotion ?? null;";
/** Shorter than adb itself waits, so a start that is never accepted says so. */
const START_ACCEPTED_WITHIN_S = 20;
const NOT_ACCEPTED = "Android kept handing the start to the last screen";
/** Asks again while Android hands the start to the last screen, which it does until the app has heard Back and closes it. */
const START_A_NEW_SCREEN = `ends=$((SECONDS + ${String(START_ACCEPTED_WITHIN_S)})); while am start -n ${ANDROID_TEST_MAIN_COMPONENT} 2>&1 | grep -q "Activity not started"; do [ $SECONDS -lt $ends ] || { echo "${NOT_ACCEPTED}"; break; }; done`;
/** Asks from the first page, so nothing but Back stands between the scan's start and the screen closing. */
const ASK_FOR_A_FOLDER = `void window.__TAURI_INTERNALS__.invoke("add_library_folder", { kept: "never" }); return true;`;
/** Every one of these needs Android's main thread, more at once than wry's own queue for it had room for. */
const ASK_THE_PHONE = `for (let call = 0; call < ${String(CALLS_AT_ONCE)}; call += 1) window.__TAURI_INTERNALS__.invoke("system_clock").catch(() => undefined); return true;`;
const READ_FOLDERS = `return window.__TAURI_INTERNALS__.invoke("library_folders", { after: null }).then(({ folders }) => folders.map(({ name }) => name));`;
const bookCount = (name: string): string =>
  `const { invoke } = window.__TAURI_INTERNALS__; return invoke("library_folders", { after: null }).then(({ folders }) => { const folder = folders.find((folder) => folder.name === ${JSON.stringify(name)}); return folder === undefined ? null : invoke("library_folder_book_count", { id: folder.id }); });`;
/** A folder still linked once its files are gone puts a notice above the covers a moment after they show, where a tap meant for one then lands. */
const removeFolder = (name: string): string =>
  `const { invoke } = window.__TAURI_INTERNALS__; return invoke("library_folders", { after: null }).then(({ folders }) => Promise.all(folders.filter((folder) => folder.name === ${JSON.stringify(name)}).map(({ id }) => invoke("remove_library_folder", { id }))));`;

const transitionScale = androidSetting("global", "transition_animation_scale");
const animatorScale = androidSetting("global", "animator_duration_scale");

function processId(): Promise<string> {
  return adbShell(`pidof ${ANDROID_TEST_APP_ID} || true`);
}

async function press(session: Session, keycode: number): Promise<void> {
  await session.runMobileCommand("pressKey", { keycode });
}

/** Keeps the page's requests back until the app's next screen closes, which then holds the main thread they want. */
async function closeSlowly(): Promise<void> {
  const answer = await adbShell(
    "am",
    "broadcast",
    "-n",
    SLOW_CLOSE,
    "--el",
    "heldForMs",
    String(SLOW_CLOSE_MS),
  );
  expect(answer).toContain(BROADCAST_TAKEN);
}

async function goBackFromTheBook(session: Session): Promise<void> {
  await press(session, BACK_KEY);
  await press(session, BACK_KEY);
  await session.waitFor(LIBRARY_HEADING);
}

async function screens(): Promise<number> {
  const activities = await adbShell("dumpsys", "activity", "activities");
  return activities.match(LIVE_SCREENS)?.length ?? 0;
}

async function hasScreen(): Promise<boolean> {
  return (await screens()) > 0;
}

async function waitForNoScreen(): Promise<void> {
  await pollUntil(
    async () => ((await hasScreen()) ? undefined : true),
    CLOSE_TIMEOUT_MS,
    "the app's screen to close",
  );
}

/** Leaves from the first page, where Back closes the app's only screen for good. */
async function closeTheScreen(session: Session): Promise<void> {
  await openLibraryPage(session);
  await session.waitFor(LIBRARY_HEADING);
  await press(session, BACK_KEY);
  await waitForNoScreen();
}

async function reopen(session: Session): Promise<void> {
  await bringAppBack(session);
  await showTheOnlyPage(session);
}

function asTheApp(command: string): Promise<string> {
  return adbShell(`run-as ${ANDROID_TEST_APP_ID} sh -c '${command}'`);
}

/** Counts the files the library has recorded, whether or not the app runs. */
async function recordedFiles(): Promise<number> {
  return Number(
    await asTheApp(`sqlite3 ${LIBRARY} "SELECT count(*) FROM book_file"`),
  );
}

/** Counts what the app still holds once it has tidied its memory, which this signal makes it do. */
async function heldInMemory(): Promise<{ screens: number; pages: number }> {
  await asTheApp(`kill -USR1 ${await processId()}`);
  const memory = await adbShell("dumpsys", "meminfo", ANDROID_TEST_APP_ID);
  const count = (kind: RegExp) => Number(kind.exec(memory)?.[1]);
  return { screens: count(HELD_SCREENS), pages: count(HELD_PAGES) };
}

/** Puts a folder where the library's database belongs, so the app cannot open it until the database is put back. */
async function hideTheLibrary(): Promise<void> {
  await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
  await asTheApp(
    `mkdir ${HIDDEN_LIBRARY} && mv ${LIBRARY}* ${HIDDEN_LIBRARY}/ && mkdir ${LIBRARY}`,
  );
}

async function putTheLibraryBack(): Promise<void> {
  await asTheApp(
    `if [ -d ${HIDDEN_LIBRARY} ]; then rmdir ${LIBRARY} && mv ${HIDDEN_LIBRARY}/* . && rmdir ${HIDDEN_LIBRARY}; fi`,
  );
}

/** Opens the app while its last screen is still closing, which a slow phone takes long over, and waits for that one to go. */
async function reopenBeforeTheLastScreenGoes(session: Session): Promise<void> {
  await openLibraryPage(session);
  await session.waitFor(LIBRARY_HEADING);
  const scaleBefore = await transitionScale.read();
  await transitionScale.put(SLOW_TRANSITIONS);
  try {
    const started = await adbShell(
      `input keyevent ${String(BACK_KEY)}; ${START_A_NEW_SCREEN}`,
    );
    if (started.includes(NOT_ACCEPTED)) {
      throw new Error(
        `${NOT_ACCEPTED} for ${String(START_ACCEPTED_WITHIN_S)} seconds`,
      );
    }
    await pollUntil(
      async () => ((await screens()) === 1 ? true : undefined),
      CLOSE_TIMEOUT_MS,
      "the last screen to go",
    );
    await showTheOnlyPage(session);
  } finally {
    await transitionScale.restore(scaleBefore);
  }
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
  let booksToScan = "";

  useSampleLibraryFromFiles(appSession);

  async function addBooksToScan(parent: DocumentsFixture): Promise<void> {
    await openLibraryPage(appSession());
    await appSession().waitFor(LIBRARY_HEADING);
    await appSession().run(ASK_FOR_A_FOLDER);
    await pickSampleLibrary(appSession(), {
      name: booksToScan,
      parent: parent.name,
    });
  }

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
      booksToScan = await pushBooksToScan(books);
      await addBooksToScan(books);

      const atClosing = await pollUntil(
        async () => {
          const scans = await folderScans(appSession());
          return scans.includes('"running"') ? scans : undefined;
        },
        SCAN_TIMEOUT_MS,
        "the scan to start",
      );
      await press(appSession(), BACK_KEY);
      await waitForNoScreen();
      await reopen(appSession());
      const reopened = await folderScans(appSession());
      const scanned = await finishedScan(appSession());

      expect(atClosing).toContain('"running"');
      expect(reopened).not.toBe("[]");
      expect(scanned).toContain(`"books":${String(BOOKS_TO_SCAN)}`);
      expect(scanned).toContain('"unreadableBooks":0');
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "reads the rest of a folder once the app was stopped halfway",
    async () => {
      if (books === undefined) {
        throw new Error("the books to scan were never put on the device");
      }
      await appSession().run(removeFolder(booksToScan));
      await addBooksToScan(books);
      await pollUntil(
        async () =>
          HALFWAY.test(await folderScans(appSession())) ? true : undefined,
        SCAN_TIMEOUT_MS,
        "the scan to be halfway",
      );

      await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
      const recordedAtTheStop = await recordedFiles();
      await reopen(appSession());

      await expect
        .poll(() => appSession().run(bookCount(booksToScan)), {
          timeout: SCAN_TIMEOUT_MS,
        })
        .toBe(BOOKS_TO_SCAN);
      expect(await recordedFiles()).toBeGreaterThan(recordedAtTheStop);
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
        await appSession().run(removeFolder(sample.name));
        expect(await appSession().run(READ_FOLDERS)).not.toContain(sample.name);
      });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "lets go of each closed screen and its page",
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await closeTheScreen(appSession());
        await reopen(appSession());
      }

      await expect
        .poll(heldInMemory, { timeout: FOLLOW_TIMEOUT_MS })
        .toEqual(HELD_AFTER_ANY_ROUND);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "follows the phone's settings when opened before the last screen has gone",
    async () => {
      const scaleBefore = await animatorScale.read();
      onTestFinished(() => animatorScale.restore(scaleBefore));
      await animatorScale.put(ANIMATIONS_KEPT);

      await reopenBeforeTheLastScreenGoes(appSession());
      const atOpening = await appSession().run(SYSTEM_MOTION);
      await animatorScale.put(ANIMATIONS_REMOVED);

      expect(atOpening).toBe("kept");
      await expect
        .poll(() => appSession().run(SYSTEM_MOTION), {
          timeout: FOLLOW_TIMEOUT_MS,
        })
        .toBe("removed");
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "opens again after closing with the page's requests still waiting",
    async () => {
      const before = await processId();

      for (let round = 0; round < ROUNDS; round += 1) {
        await openLibraryPage(appSession());
        await appSession().waitFor(LIBRARY_HEADING);
        await closeSlowly();
        await appSession().run(ASK_THE_PHONE);
        await press(appSession(), BACK_KEY);
        await waitForNoScreen();
        await reopen(appSession());
      }

      expect(await processId()).toBe(before);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "opens the library again after a launch that could not",
    async () => {
      await hideTheLibrary();
      onTestFinished(async () => {
        await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
        await putTheLibraryBack();
        await reopen(appSession());
      });
      await reopen(appSession());
      await appSession().waitFor(LIBRARY_PROBLEM);
      const before = await processId();
      await press(appSession(), BACK_KEY);
      await waitForNoScreen();
      await putTheLibraryBack();

      await reopen(appSession());

      await showSampleSeries(appSession());
      expect(await processId()).toBe(before);
    },
    TEST_TIMEOUT_MS,
  );
});
