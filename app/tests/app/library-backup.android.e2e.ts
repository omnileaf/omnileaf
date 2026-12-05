import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, expect, test } from "vitest";

import {
  describeOnEmulator,
  FINISHED_SCAN_REPORT,
  mainNavigationLink,
  openLibraryPage,
} from "./app-session.ts";
import { adbShell, ANDROID_TEST_APP_ID } from "./android-settings.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  addSampleLibraryFromFiles,
  createSampleLibraryOnDevice,
  type SampleLibraryFixture,
} from "./files-sample-library.ts";
import { finishFirstLaunchIfShown } from "./first-launch.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { type Locator, pollUntil, type Session, xpath } from "./webdriver.ts";

const BACKUP_NAME = "Omnileaf Library.omnileaf-backup";
const NOT_A_BACKUP_NAME = "Not a backup.omnileaf-backup";
const BACKUP_MAGIC = "OMNILEAF-BACKUP";
const CATEGORY = "Backup shelf";
const TAG = "Backup tag";
const READ_PAGE = 2;
const BOOKMARKED_PAGE = 1;
const BACK_KEY = 4;
const PICKER = "com.android.documentsui";
const ADB_TIMEOUT_MS = 30_000;
const PICKER_TIMEOUT_MS = 30_000;
const PICKER_SETTLES_MS = 5_000;
const SETUP_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 180_000;
const SCAN_TIMEOUT_MS = 60_000;

const SETTINGS_LINK = mainNavigationLink("Settings");
const STORAGE_PAGE = "/settings/storage";
const BACKUP_PAGE = "/settings/storage/backup";
const LIBRARY_PAGE = "/settings/library";
const ADD_A_FOLDER = xpath("//main//button[normalize-space()='Add a folder']");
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
const DOCUMENTS_CRUMB = xpath(
  "//*[@resource-id='com.android.documentsui:id/breadcrumb_text'][@text='Documents']",
);
const PICKER_BUTTON = "//*[@resource-id='android:id/button1']";
const USE_THIS_FOLDER = xpath(
  `${PICKER_BUTTON}[@text='USE THIS FOLDER' or @text='Use this folder']`,
);
const ALLOW = xpath(`${PICKER_BUTTON}[@text='ALLOW' or @text='Allow']`);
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
    const listed = await invoke("library_series", {
      after: null,
      listing: await invoke("library_listing"),
    });
    if (!listed.series.some(({ id }) => id === "${series}")) {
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

async function putNotABackupIn(folder: DocumentsFixture): Promise<void> {
  const local = await mkdtemp(join(tmpdir(), "omnileaf-not-a-backup-"));
  try {
    const file = join(local, NOT_A_BACKUP_NAME);
    await writeFile(file, "These are not the bytes of a library backup.\n");
    await run("adb", ["push", file, folder.path], { timeout: ADB_TIMEOUT_MS });
  } finally {
    await rm(local, { recursive: true, force: true });
  }
}

async function backupFileStart(folder: DocumentsFixture): Promise<string> {
  return adbShell(
    `head -c ${String(BACKUP_MAGIC.length)} '${folder.path}/${BACKUP_NAME}' 2>/dev/null || true`,
  );
}

function pickerRoot(name: string): Locator {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/roots_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

function listedInPicker(name: string): Locator {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/dir_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

/** The system picker opens at the storage root or wherever it was last left, and lists media roots beside the storage root, which it names after the device model. */
async function openSharedDocuments(session: Session): Promise<void> {
  const listed = await session.findWithin(
    listedInPicker("Documents"),
    PICKER_SETTLES_MS,
  );
  const crumb = listed ?? (await session.findWithin(DOCUMENTS_CRUMB, 0));
  if (crumb !== undefined) {
    await crumb.click();
    return;
  }
  const storage = await adbShell("getprop", "ro.product.model");
  await (await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS)).click();
  await (await session.waitFor(pickerRoot(storage))).click();
  await (await session.waitFor(listedInPicker("Documents"))).click();
}

async function openFolderInPicker(
  session: Session,
  folders: readonly string[],
): Promise<void> {
  await openSharedDocuments(session);
  for (const folder of folders) {
    await (await session.waitFor(listedInPicker(folder))).click();
  }
}

async function grantSampleLibraryAgain(
  session: Session,
  sample: SampleLibraryFixture,
): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await followLink(session, LIBRARY_PAGE);
  await (await session.waitFor(ADD_A_FOLDER)).click();
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, [sample.parent, sample.name]);
    await (await session.waitFor(USE_THIS_FOLDER)).click();
    await (await session.waitFor(ALLOW)).click();
  });
  await session.waitFor(FINISHED_SCAN_REPORT, SCAN_TIMEOUT_MS);
}

async function pickerClosed(session: Session): Promise<true | undefined> {
  if ((await session.runMobileCommand("getCurrentPackage", {})) !== PICKER) {
    return true;
  }
  await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
  return undefined;
}

/** The save picker focuses its file name, so the first Back only hides the keyboard. */
async function backOutOfThePicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS);
    await pollUntil(
      () => pickerClosed(session),
      PICKER_TIMEOUT_MS,
      "the picker to close",
    );
  });
}

async function pickFile(
  session: Session,
  folder: DocumentsFixture,
  name: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, [folder.name]);
    await (await session.waitFor(listedInPicker(name))).click();
  });
}

async function saveIn(
  session: Session,
  folder: DocumentsFixture,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, [folder.name]);
    await (await session.waitFor(SAVE)).click();
  });
}

async function followLink(session: Session, href: string): Promise<void> {
  await session.waitFor(xpath(`//main//a[@href='${href}']`));
  await session.run(
    `document.querySelector("main a[href='${href}']").click(); return true;`,
  );
}

async function openBackupPage(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await followLink(session, STORAGE_PAGE);
  await followLink(session, BACKUP_PAGE);
  await session.waitFor(RESTORE_FROM_FILE);
}

async function shownLibrary(
  session: Session,
  series: string,
): Promise<unknown> {
  return JSON.parse(String(await session.run(readLibrary(series))));
}

async function settled(session: Session): Promise<void> {
  await session.waitUntil(NOTHING_SAID, "the backup page to settle");
}

describeOnEmulator("library backup", (appSession) => {
  let backups: DocumentsFixture | undefined;
  let sample: SampleLibraryFixture | undefined;
  let series = "";
  let library: unknown;

  function backupFolder(): DocumentsFixture {
    if (backups === undefined) {
      throw new Error("the backup folder was not made");
    }
    return backups;
  }

  function sampleLibrary(): SampleLibraryFixture {
    if (sample === undefined) {
      throw new Error("the sample library was not put on the device");
    }
    return sample;
  }

  beforeAll(async () => {
    backups = await createDocumentsFixture("Omnileaf E2E");
    await putNotABackupIn(backups);
    sample = await createSampleLibraryOnDevice();
    await addSampleLibraryFromFiles(appSession(), sample);
    series = String(await appSession().run(SEED_LIBRARY));
    library = await shownLibrary(appSession(), series);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await sample?.remove();
    await backups?.remove();
  });

  test(
    "cancelling the save picker writes no file and says nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(EXPORT)).click();

      await backOutOfThePicker(appSession());

      await settled(appSession());
      expect(await backupFileStart(backupFolder())).toBe("");
    },
  );

  test(
    "exports a backup file through the system document picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(EXPORT)).click();

      await saveIn(appSession(), backupFolder());

      await appSession().waitFor(SAVED, PICKER_TIMEOUT_MS);
      expect(await backupFileStart(backupFolder())).toBe(BACKUP_MAGIC);
    },
  );

  test(
    "cancelling the open picker changes nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE_FROM_FILE)).click();

      await backOutOfThePicker(appSession());

      await settled(appSession());
      expect(await appSession().run(NO_PREVIEW)).toBe(true);
      expect(await shownLibrary(appSession(), series)).toEqual(library);
    },
  );

  test(
    "refuses a file that is not a backup and keeps the library",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE_FROM_FILE)).click();

      await pickFile(appSession(), backupFolder(), NOT_A_BACKUP_NAME);

      await appSession().waitFor(REFUSED, PICKER_TIMEOUT_MS);
      expect(await appSession().run(NO_PREVIEW)).toBe(true);
      expect(await shownLibrary(appSession(), series)).toEqual(library);
    },
  );

  test(
    "after the app's data is cleared, previews the backup, replaces nothing before Restore, then brings the library back once its folder is granted again",
    { timeout: SETUP_TIMEOUT_MS },
    async () => {
      expect(await adbShell("pm", "clear", ANDROID_TEST_APP_ID)).toBe(
        "Success",
      );
      await appSession().runMobileCommand("activateApp", {
        appId: ANDROID_TEST_APP_ID,
      });
      await followRestartedApp(appSession());
      await finishFirstLaunchIfShown(appSession());
      expect(await shownLibrary(appSession(), series)).toEqual({
        categories: [],
        tags: [],
      });
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE_FROM_FILE)).click();

      await pickFile(appSession(), backupFolder(), BACKUP_NAME);

      const preview = await appSession().waitFor(PREVIEW, PICKER_TIMEOUT_MS);
      const counts = await preview.text();
      expect(counts).toContain("Books with progress or bookmarks: 1");
      expect(counts).toContain("Series with edits or labels: 1");
      expect(counts).toContain("Bookmarks: 1");
      expect(counts).toContain("Categories: 1");
      expect(await shownLibrary(appSession(), series)).toEqual({
        categories: [],
        tags: [],
      });

      await (await appSession().waitFor(CONFIRM)).click();
      await appSession().waitFor(RESTORED);
      await appSession().waitFor(LINK_FOLDERS);
      await grantSampleLibraryAgain(appSession(), sampleLibrary());

      expect(await shownLibrary(appSession(), series)).toEqual(library);
      expect(library).toMatchObject({
        categories: [CATEGORY],
        tags: [TAG],
        labelled: { categories: [CATEGORY], tags: [TAG] },
        reading: { state: "started", page: READ_PAGE + 1 },
        isBookmarked: true,
      });
    },
  );
});
