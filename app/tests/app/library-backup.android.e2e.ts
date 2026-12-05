import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, expect, test } from "vitest";

import {
  describeOnEmulator,
  mainNavigationLink,
  openLibraryPage,
} from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  putSampleLibraryOnTheDevice,
  removeSampleLibraryFromTheDevice,
  SHARED_DOCUMENTS,
} from "./files-sample-library.ts";
import { type Session, xpath } from "./webdriver.ts";

const BACKUP_NAME = "Omnileaf Library.omnileaf-backup";
const BACKUP_ON_DEVICE = `${SHARED_DOCUMENTS}/${BACKUP_NAME}`;
const NOT_A_BACKUP_NAME = "Not a backup.omnileaf-backup";
const NOT_A_BACKUP_ON_DEVICE = `${SHARED_DOCUMENTS}/${NOT_A_BACKUP_NAME}`;
const BACKUP_MAGIC = "OMNILEAF-BACKUP";
const CATEGORY = "Backup shelf";
const TAG = "Backup tag";
const READ_PAGE = 2;
const BOOKMARKED_PAGE = 1;
const BACK_KEY = 4;
const ADB_TIMEOUT_MS = 30_000;
const PICKER_TIMEOUT_MS = 30_000;
const SETUP_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 180_000;

const SETTINGS_LINK = mainNavigationLink("Settings");
const STORAGE_ROW = xpath("//main//a[@href='/settings/storage']");
const BACKUP_ROW = xpath("//main//a[@href='/settings/storage/backup']");
const EXPORT = xpath("//main//button[normalize-space()='Export backup']");
const RESTORE_FROM_FILE = xpath(
  "//main//button[normalize-space()='Restore from a file']",
);
const SAVED = xpath(
  "//main//*[@role='status'][normalize-space()='Backup saved.']",
);
const REFUSED = xpath(
  "//main//*[@role='alert'][normalize-space()='Couldn’t open this file as a backup.']",
);
const RESTORED = xpath(
  "//main//*[@role='status'][normalize-space()='Library restored.']",
);
const PREVIEW = xpath("//*[@role='alertdialog']");
const CONFIRM = xpath(
  "//*[@role='alertdialog']//button[normalize-space()='Restore backup']",
);
const LINK_FOLDERS = xpath(
  "//main//button[normalize-space()='Link book folders']",
);
const NOTHING_SAID =
  "return document.querySelector('main [role=alert]') === null && (document.querySelector('main [role=status]')?.textContent ?? '').trim() === '';";
const NO_PREVIEW =
  "return document.querySelector('[role=alertdialog]') === null;";

const SHOW_ROOTS = xpath("//*[@content-desc='Show roots']");
const DEVICE_STORAGE_ROOT = xpath(
  "//*[@resource-id='com.android.documentsui:id/roots_list']//*[@resource-id='android:id/title'][not(@text='Recent') and not(@text='Downloads')]",
);
const SAVE = xpath(
  "//*[@resource-id='android:id/button1'][@text='SAVE' or @text='Save']",
);

const SEED_LIBRARY = `return (async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const listing = await invoke("library_listing");
  const [series] = (await invoke("library_series", { after: null, listing })).series;
  const [book] = (await invoke("series_books", {
    id: series.id,
    listing: { shown: "all", direction: "ascending" },
    after: null,
  })).books;
  const opened = await invoke("open_book", { id: book.id, undecodable: [] });
  await invoke("reading_restored", { id: book.id, page: opened.startPage, utcOffset: 0, arrival: "opened" });
  await invoke("page_shown", { id: book.id, page: ${String(READ_PAGE)}, utcOffset: 0 });
  await invoke("close_book", { id: book.id });
  await invoke("bookmark_pages", { book: book.id, pages: [${String(BOOKMARKED_PAGE)}], isBookmarked: true });
  await invoke("label_series", {
    series: [series.id],
    changes: {
      categoriesAdded: [],
      categoriesRemoved: [],
      categoriesCreated: ["${CATEGORY}"],
      tagsAdded: ["${TAG}"],
      tagsRemoved: [],
    },
  });
  return series.id;
})();`;

function readLibrary(series: string): string {
  return `return (async () => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const categories = (await invoke("library_categories")).map(({ name }) => name);
    const tags = (await invoke("library_tags")).map(({ name }) => name);
    const listing = await invoke("library_series", {
      after: null,
      listing: await invoke("library_listing"),
    });
    if (!listing.series.some(({ id }) => id === "${series}")) {
      return JSON.stringify({ categories, tags });
    }
    const labels = await invoke("series_labels", { series: ["${series}"] });
    const [book] = (await invoke("series_books", {
      id: "${series}",
      listing: { shown: "all", direction: "ascending" },
      after: null,
    })).books;
    return JSON.stringify({
      categories,
      tags,
      labelled: {
        categories: labels.categories.map(({ category }) => category.name),
        tags: labels.tags.map(({ tag }) => tag),
      },
      reading: book.reading,
      isBookmarked: book.isBookmarked,
    });
  })();`;
}

const run = promisify(execFile);

async function adb(...args: string[]): Promise<string> {
  const { stdout } = await run("adb", args, { timeout: ADB_TIMEOUT_MS });
  return stdout;
}

async function removeBackupFiles(): Promise<void> {
  await adb("shell", "rm", "-f", `'${BACKUP_ON_DEVICE}'`);
  await adb("shell", "rm", "-f", `'${NOT_A_BACKUP_ON_DEVICE}'`);
}

async function putNotABackupOnTheDevice(): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "omnileaf-not-a-backup-"));
  try {
    const file = join(folder, NOT_A_BACKUP_NAME);
    await writeFile(file, "These are not the bytes of a library backup.\n");
    await adb("push", file, SHARED_DOCUMENTS);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function backupFileStart(): Promise<string> {
  return adb(
    "shell",
    `head -c ${String(BACKUP_MAGIC.length)} '${BACKUP_ON_DEVICE}' 2>/dev/null`,
  );
}

function inDocuments(name: string): ReturnType<typeof xpath> {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/dir_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

/** The system picker reopens wherever it was last left, so each pick starts from the device's own storage. */
async function openSharedDocuments(session: Session): Promise<void> {
  await (await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS)).click();
  await (await session.waitFor(DEVICE_STORAGE_ROOT)).click();
  await (await session.waitFor(inDocuments("Documents"))).click();
}

async function backOutOfThePicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS);
    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
  });
}

async function pickFromDocuments(
  session: Session,
  name: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openSharedDocuments(session);
    await (await session.waitFor(inDocuments(name))).click();
  });
}

async function saveInDocuments(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await openSharedDocuments(session);
    await (await session.waitFor(SAVE)).click();
  });
}

async function openBackupPage(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await (await session.waitFor(STORAGE_ROW)).click();
  await (await session.waitFor(BACKUP_ROW)).click();
  await session.waitFor(RESTORE_FROM_FILE);
}

async function shownLibrary(
  session: Session,
  series: string,
): Promise<unknown> {
  return JSON.parse(String(await session.run(readLibrary(series))));
}

let backedUpSeries = "";
let backedUpLibrary: unknown;

describeOnEmulator("library backup: export and refusals", (appSession) => {
  beforeAll(async () => {
    await removeBackupFiles();
    await putNotABackupOnTheDevice();
    await putSampleLibraryOnTheDevice();
    await addSampleLibraryFromFiles(appSession());
    backedUpSeries = String(await appSession().run(SEED_LIBRARY));
    backedUpLibrary = await shownLibrary(appSession(), backedUpSeries);
  }, SETUP_TIMEOUT_MS);

  test(
    "cancelling the save picker writes no file and says nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(EXPORT)).click();

      await backOutOfThePicker(appSession());

      await appSession().waitFor(RESTORE_FROM_FILE);
      expect(await appSession().run(NOTHING_SAID)).toBe(true);
      expect(await backupFileStart()).toBe("");
    },
  );

  test(
    "exports a backup file through the system document picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(EXPORT)).click();

      await saveInDocuments(appSession());

      await appSession().waitFor(SAVED, PICKER_TIMEOUT_MS);
      expect(await backupFileStart()).toBe(BACKUP_MAGIC);
    },
  );

  test(
    "cancelling the open picker changes nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE_FROM_FILE)).click();

      await backOutOfThePicker(appSession());

      await appSession().waitFor(RESTORE_FROM_FILE);
      expect(await appSession().run(NO_PREVIEW)).toBe(true);
      expect(await appSession().run(NOTHING_SAID)).toBe(true);
      expect(await shownLibrary(appSession(), backedUpSeries)).toEqual(
        backedUpLibrary,
      );
    },
  );

  test(
    "refuses a file that is not a backup and keeps the library",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE_FROM_FILE)).click();

      await pickFromDocuments(appSession(), NOT_A_BACKUP_NAME);

      await appSession().waitFor(REFUSED, PICKER_TIMEOUT_MS);
      expect(await appSession().run(NO_PREVIEW)).toBe(true);
      expect(await shownLibrary(appSession(), backedUpSeries)).toEqual(
        backedUpLibrary,
      );
    },
  );
});

describeOnEmulator(
  "library backup: restore on a fresh install",
  (appSession) => {
    afterAll(async () => {
      await removeBackupFiles();
      await removeSampleLibraryFromTheDevice();
    });

    test(
      "previews the backup, replaces nothing before Restore, then brings the library back once its folder is granted again",
      { timeout: SETUP_TIMEOUT_MS },
      async () => {
        expect(await shownLibrary(appSession(), backedUpSeries)).toEqual({
          categories: [],
          tags: [],
        });
        await openBackupPage(appSession());
        await (await appSession().waitFor(RESTORE_FROM_FILE)).click();

        await pickFromDocuments(appSession(), BACKUP_NAME);

        const preview = await appSession().waitFor(PREVIEW, PICKER_TIMEOUT_MS);
        const counts = await preview.text();
        expect(counts).toContain("Books with progress or bookmarks: 1");
        expect(counts).toContain("Series with edits or labels: 1");
        expect(counts).toContain("Bookmarks: 1");
        expect(counts).toContain("Categories: 1");
        expect(await shownLibrary(appSession(), backedUpSeries)).toEqual({
          categories: [],
          tags: [],
        });

        await (await appSession().waitFor(CONFIRM)).click();
        await appSession().waitFor(RESTORED);
        await appSession().waitFor(LINK_FOLDERS);
        await addSampleLibraryFromFiles(appSession());

        expect(await shownLibrary(appSession(), backedUpSeries)).toEqual(
          backedUpLibrary,
        );
        expect(backedUpLibrary).toMatchObject({
          categories: [CATEGORY],
          tags: [TAG],
          labelled: { categories: [CATEGORY], tags: [TAG] },
          reading: { state: "started", page: READ_PAGE + 1 },
          isBookmarked: true,
        });
      },
    );
  },
);
