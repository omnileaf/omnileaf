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
import { adbShell, ANDROID_TEST_APP_ID } from "./android-settings.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  listedInPicker,
  openFolderInPicker,
  PICKER_TIMEOUT_MS,
} from "./documents-picker.ts";
import {
  addSampleLibraryFromFiles,
  createSampleLibraryOnDevice,
  pickSampleLibrary,
  type SampleLibraryFixture,
} from "./files-sample-library.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const BACKUP_NAME = "Omnileaf Library.omnileaf-backup";
const NOT_A_BACKUP_NAME = "Not a backup.omnileaf-backup";
const BACKUP_MAGIC = "OMNILEAF-BACKUP";
const CATEGORIES = ["Backup shelf 01", "Backup shelf 02"];
const TAG = "Backup tag";
const EDITED_TITLE = "Backup Title 01";
const READ_PAGE = 2;
const BOOKMARKED_PAGE = 1;
const BACK_KEY = 4;
const PICKER = "com.android.documentsui";
const ADB_TIMEOUT_MS = 30_000;
const SCAN_TIMEOUT_MS = 60_000;
const SETUP_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 180_000;
const FRESH_TEST_TIMEOUT_MS = 300_000;

const SETTINGS_LINK = mainNavigationLink("Settings");
const STORAGE_PAGE = "/settings/storage";
const BACKUP_PAGE = "/settings/storage/backup";
const EXPORT = xpath("//main//button[normalize-space()='Export']");
const RESTORE = xpath("//main//button[normalize-space()='Restore']");
const RESTORE_A_BACKUP = xpath(
  "//main//button[normalize-space()='Restore a backup']",
);
const LINK_FOLDERS = xpath("//main//button[normalize-space()='Link folders']");
const EXPORTED = xpath("//*[normalize-space()='Backup exported']");
const REFUSED = xpath(
  "//*[normalize-space()='That file isn’t an Omnileaf backup']",
);
const RESTORED = xpath(
  "//main//p[normalize-space()='Library restored. Link the same book folders to bring your books back.']",
);
const PREVIEW = xpath("//*[@role='alertdialog']");
const DISMISS = xpath(
  "//button[normalize-space()='Dismiss' or @aria-label='Dismiss']",
);
const CONFIRM = xpath(
  "//*[@role='alertdialog']//button[normalize-space()='Restore']",
);
const HOME_STEP = xpath("//h1[normalize-space()='Where your library lives']");
const LINK_STEP = xpath(
  "//h1[normalize-space()='Already have comics or books?']",
);
const CHOICES_STEP = xpath("//h1[normalize-space()='A few choices']");
const ADD_A_FOLDER = xpath("//main//button[normalize-space()='Add a folder']");
const WHY_SHEET_CONTINUE = xpath(
  "//*[@role='alertdialog']//button[normalize-space()='Continue']",
);
const OPEN_MY_LIBRARY = xpath(
  "//main//button[starts-with(normalize-space(), 'Open my library')]",
);
const SAVE = xpath(
  "//*[@resource-id='android:id/button1'][@text='SAVE' or @text='Save']",
);
const IDLE =
  "return document.querySelector('main button[aria-busy=true]') === null && document.querySelector('main button[aria-disabled=true]') === null;";
const NO_PREVIEW =
  "return document.querySelector('[role=alertdialog]') === null;";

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
      categoriesCreated: ${JSON.stringify(CATEGORIES)},
      tagsAdded: ["${TAG}"],
      tagsRemoved: [],
    },
  });
  await invoke("edit_series_details", {
    series: series.id,
    edits: { title: "${EDITED_TITLE}", people: null, tags: null, summary: null, isMarkedAdult: false },
  });
  await invoke("set_library_listing", {
    listing: { ...listing, sort: { by: "lastRead", direction: "descending" } },
  });
  const adult = await invoke("library_adult_content");
  await invoke("set_library_adult_content", { content: { ...adult, treatment: "hide" } });
  return series.id;
})();`;

const CHANGE_LIBRARY = `return (async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const listing = await invoke("library_listing");
  await invoke("set_library_listing", {
    listing: { ...listing, sort: { by: "title", direction: "ascending" } },
  });
  return true;
})();`;

function readLibrary(series: string): string {
  return `return (async () => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const categories = (await invoke("library_categories")).map(({ name }) => name);
    const tags = (await invoke("library_tags")).map(({ name }) => name);
    const listing = await invoke("library_listing");
    const adult = (await invoke("library_adult_content")).treatment;
    const listed = await invoke("library_series", { after: null, listing });
    if (!listed.series.some(({ id }) => id === "${series}")) {
      return JSON.stringify({ categories, tags, sort: listing.sort, adult });
    }
    const labels = await invoke("series_labels", { series: ["${series}"] });
    const details = await invoke("series_details", { series: "${series}" });
    const [book] = (await invoke("series_books", {
      id: "${series}",
      listing: { shown: "all", direction: "ascending" },
      after: null,
    })).books;
    return JSON.stringify({
      categories,
      tags,
      sort: listing.sort,
      adult,
      labelled: {
        categories: labels.categories.map(({ category }) => category.name),
        tags: labels.tags.map(({ tag }) => tag),
      },
      title: details.title.edited,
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
    await pollUntil(
      async () =>
        (await session.runMobileCommand("getCurrentPackage", {})) === PICKER
          ? true
          : undefined,
      PICKER_TIMEOUT_MS,
      "the picker to open",
    );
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
  await session.waitFor(RESTORE);
}

async function shownLibrary(
  session: Session,
  series: string,
): Promise<unknown> {
  return JSON.parse(String(await session.run(readLibrary(series))));
}

async function settled(session: Session): Promise<void> {
  await session.waitUntil(IDLE, "the backup actions to be available again");
}

async function leaveStepWith(session: Session, label: string): Promise<void> {
  await (
    await session.waitFor(
      xpath(`//main//button[starts-with(normalize-space(), '${label}')]`),
    )
  ).click();
}

async function seriesListed(
  session: Session,
  series: string,
): Promise<true | undefined> {
  const listed = await session.run(
    `const invoke = window.__TAURI_INTERNALS__.invoke; return invoke("library_listing").then((listing) => invoke("library_series", { after: null, listing })).then(({ series }) => series.some(({ id }) => id === "${series}")).catch(() => false);`,
  );
  return listed === true ? true : undefined;
}

describeOnEmulator("library backup", (appSession) => {
  const folders: DocumentsFixture[] = [];
  let sample: SampleLibraryFixture | undefined;
  let series = "";
  let library: unknown;

  async function newFolder(): Promise<DocumentsFixture> {
    const folder = await createDocumentsFixture("Omnileaf E2E");
    folders.push(folder);
    return folder;
  }

  function sampleLibrary(): SampleLibraryFixture {
    if (sample === undefined) {
      throw new Error("the sample library was not put on the device");
    }
    return sample;
  }

  async function exportInto(folder: DocumentsFixture): Promise<void> {
    await openBackupPage(appSession());
    await (await appSession().waitFor(EXPORT)).click();
    await saveIn(appSession(), folder);
    await appSession().waitFor(EXPORTED, PICKER_TIMEOUT_MS);
    await settled(appSession());
  }

  beforeAll(async () => {
    sample = await createSampleLibraryOnDevice();
    await addSampleLibraryFromFiles(appSession(), sample);
    series = String(await appSession().run(SEED_LIBRARY));
    library = await shownLibrary(appSession(), series);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await sample?.remove();
    for (const folder of folders) {
      await folder.remove();
    }
  });

  test(
    "cancelling the save picker writes no file and says nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();
      await openBackupPage(appSession());
      await (await appSession().waitFor(EXPORT)).click();

      await backOutOfThePicker(appSession());

      await settled(appSession());
      expect(await appSession().findWithin(EXPORTED, 0)).toBeUndefined();
      expect(await backupFileStart(folder)).toBe("");
    },
  );

  test(
    "exports a backup file through the system document picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();

      await exportInto(folder);

      expect(await backupFileStart(folder)).toBe(BACKUP_MAGIC);
    },
  );

  test(
    "cancelling the open picker changes nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE)).click();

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
      const folder = await newFolder();
      await putNotABackupIn(folder);
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE)).click();

      await pickFile(appSession(), folder, NOT_A_BACKUP_NAME);

      await appSession().waitFor(REFUSED, PICKER_TIMEOUT_MS);
      expect(await appSession().run(NO_PREVIEW)).toBe(true);
      expect(await shownLibrary(appSession(), series)).toEqual(library);
      await (await appSession().waitFor(DISMISS)).click();
    },
  );

  test(
    "restores a backup from Settings over a changed library",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();
      await exportInto(folder);
      await appSession().run(CHANGE_LIBRARY);
      expect(await shownLibrary(appSession(), series)).not.toEqual(library);
      await openBackupPage(appSession());
      await (await appSession().waitFor(RESTORE)).click();

      await pickFile(appSession(), folder, BACKUP_NAME);
      await (await appSession().waitFor(CONFIRM, PICKER_TIMEOUT_MS)).click();

      await appSession().waitFor(RESTORED);
      expect(await shownLibrary(appSession(), series)).toEqual(library);
    },
  );

  test(
    "after the app's data is cleared, restores from the Welcome step, replaces nothing before Restore, and brings the library back once its folder is granted again",
    { timeout: FRESH_TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();
      await exportInto(folder);
      expect(await adbShell("pm", "clear", ANDROID_TEST_APP_ID)).toBe(
        "Success",
      );
      await appSession().runMobileCommand("activateApp", {
        appId: ANDROID_TEST_APP_ID,
      });
      await followRestartedApp(appSession());

      await (await appSession().waitFor(RESTORE_A_BACKUP)).click();
      await (await appSession().waitFor(RESTORE)).click();
      await pickFile(appSession(), folder, BACKUP_NAME);

      const preview = await appSession().waitFor(PREVIEW, PICKER_TIMEOUT_MS);
      const counts = await preview.text();
      for (const line of [
        "Books: 1",
        "Series: 1",
        "Bookmarks: 1",
        "Categories: 2",
      ]) {
        expect(counts).toContain(line);
      }
      expect(await shownLibrary(appSession(), series)).toMatchObject({
        categories: [],
        tags: [],
      });

      await (await appSession().waitFor(CONFIRM)).click();
      await (await appSession().waitFor(LINK_FOLDERS)).click();
      await appSession().waitFor(HOME_STEP);
      await leaveStepWith(appSession(), "Continue");
      await appSession().waitFor(LINK_STEP);
      await (await appSession().waitFor(ADD_A_FOLDER)).click();
      await (await appSession().waitFor(WHY_SHEET_CONTINUE)).click();
      await pickSampleLibrary(appSession(), sampleLibrary());
      await appSession().pollOnPage(
        () => seriesListed(appSession(), series),
        SCAN_TIMEOUT_MS,
        "the relinked series",
      );
      await leaveStepWith(appSession(), "Continue");
      await appSession().waitFor(CHOICES_STEP);
      await leaveStepWith(appSession(), "Continue");
      await (await appSession().waitFor(OPEN_MY_LIBRARY)).click();

      expect(await shownLibrary(appSession(), series)).toEqual(library);
      expect(library).toMatchObject({
        categories: CATEGORIES,
        tags: [TAG],
        sort: { by: "lastRead", direction: "descending" },
        adult: "hide",
        labelled: { categories: CATEGORIES, tags: [TAG] },
        title: EDITED_TITLE,
        reading: { state: "started", page: READ_PAGE + 1 },
        isBookmarked: true,
      });
    },
  );
});
