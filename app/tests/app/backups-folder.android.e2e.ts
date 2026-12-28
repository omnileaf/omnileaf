import { afterAll, beforeAll, expect, test } from "vitest";

import type {
  AutomaticBackups,
  BackUpNow,
  BackupStatus,
  RecentBackup,
} from "../../src/lib/ipc/bindings.ts";
import { chooseHome, pickHomeFolder } from "./android-home-fixture.ts";
import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import {
  bringAppBack,
  putAppInTheBackground,
  restartAppAsAndroidWould,
} from "./app-in-background.ts";
import {
  clickRowOfPage,
  clickWhenShown,
  describeOnEmulator,
  openLibraryPage,
  openSettingsPage,
} from "./app-session.ts";
import { clearTestApp } from "./cleared-app.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import { backOutOfThePicker } from "./documents-picker.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { clearFolderAccess } from "./folder-access.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 5 * 60_000;
const ANSWER_TIMEOUT_MS = 60_000;
const RUNS = 5;
const FOLDER_ROW = xpath("//main//button[.//*[normalize-space()='Folder']]");
const BACKED_UP = xpath("//*[normalize-space()='Backed up']");
const CHOOSE_AGAIN = xpath(
  "//main//button[normalize-space()='Choose the folder again']",
);
const NEWEST_BACKUP = xpath("(//main//li[@data-backup-at])[1]//button");
const RESTORE = xpath(
  "//*[@role='dialog' or @role='alertdialog']//button[normalize-space()='Restore']",
);
const UNDO = xpath(
  "//*[@data-sonner-toast][.//*[normalize-space()='Library restored']]//button[normalize-space()='Undo']",
);
const UNDONE = xpath("//*[normalize-space()='Restore undone']");
const STATUS =
  "return document.querySelector('main [data-backup-status]')?.textContent ?? '';";
const AUTOMATIC_BACKUP =
  /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;
const SAFETY_COPY =
  /^omnileaf-before-restore-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;
const RECORD = "no_backup/automatic-backup-record.json";
const CHOSEN = "no_backup/backups-folder.json";
const DAILY: AutomaticBackups = { on: true, every: "day", keep: "seven" };
/** An older file of each kind a folder may already hold: a copy saved by hand or by another device, a copy made before a restore, and another app's. */
const NOT_THIS_APPS = [
  "notes.txt",
  "omnileaf-2026-01-01-0900.omnileaf-backup",
  "omnileaf-before-restore-2026-01-01-0900.omnileaf-backup",
];

async function call<T>(
  session: Session,
  command: string,
  args: object = {},
): Promise<T> {
  return JSON.parse(
    String(
      await session.run(
        `return window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then((answer) => JSON.stringify(answer));`,
      ),
    ),
  ) as T;
}

interface Listing {
  readonly sort: { readonly direction: string };
}

async function sortDirection(session: Session): Promise<string> {
  return (await call<Listing>(session, "library_listing")).sort.direction;
}

/** Turns the library's sort direction over, a change a backup holds, and answers the direction it has now. */
async function changeTheLibrary(session: Session): Promise<string> {
  const listing = await call<Listing>(session, "library_listing");
  const direction =
    listing.sort.direction === "ascending" ? "descending" : "ascending";
  await call(session, "set_library_listing", {
    listing: { ...listing, sort: { ...listing.sort, direction } },
  });
  return direction;
}

async function backUp(session: Session): Promise<string> {
  const made = await call<BackUpNow>(session, "back_up_now");
  expect(made.kind).toBe("written");
  const recent = await call<RecentBackup[]>(session, "recent_backups");
  return recent[0]?.id.file ?? "";
}

async function listed(path: string): Promise<string[]> {
  const names = await adbShell(`ls '${path}' 2>/dev/null || true`);
  return names === "" ? [] : names.split(/\r?\n/u).sort();
}

function locationOf(folder: DocumentsFixture): string {
  return `› Documents › ${folder.name}`;
}

async function waitForStatus(session: Session, said: string): Promise<void> {
  await session.waitUntil(
    `return (document.querySelector('main [data-backup-status]')?.textContent ?? '').includes(${JSON.stringify(said)});`,
    `the status to say ${said}`,
    ANSWER_TIMEOUT_MS,
  );
}

/** Whether this app still keeps its access to a folder, which Android lists apart from what the open screen was handed until it closes. */
async function isGranted(folder: DocumentsFixture): Promise<boolean> {
  const granted = await adbShell("dumpsys", "activity", "permissions");
  return granted
    .split("UriPermission{")
    .some(
      (permission) =>
        permission.includes(folder.id) &&
        /\bpersisted=0x[1-9a-f]/u.test(permission),
    );
}

async function waitUntilGivenBack(folder: DocumentsFixture): Promise<void> {
  await pollUntil(
    async () => ((await isGranted(folder)) ? undefined : true),
    ANSWER_TIMEOUT_MS,
    "the access to the folder before to be given back",
  );
}

interface Unfinished {
  readonly unfinished: readonly object[];
}

async function inTheApp(command: string): Promise<string> {
  return adbShell("run-as", ANDROID_TEST_APP_ID, "sh", "-c", `'${command}'`);
}

async function record(): Promise<Unfinished> {
  return JSON.parse(await inTheApp(`cat ${RECORD}`)) as Unfinished;
}

/** Records a file as begun in a folder, as a run Android stopped while it was writing there leaves it. */
async function leaveUnfinishedIn(tree: string): Promise<void> {
  const begun = {
    place: "chosenFolder",
    folder: tree,
    file: "omnileaf-2026-01-01-0900.omnileaf-backup.partial",
    atMs: 1_767_225_600_000,
  };
  const left = JSON.stringify({ ...(await record()), unfinished: [begun] });
  const encoded = Buffer.from(left).toString("base64");
  await inTheApp(`echo ${encoded} | base64 -d > ${RECORD}`);
}

/** Restores the newest backup in the list of the page, and waits for the notice that offers its Undo. */
async function restoreNewest(session: Session): Promise<void> {
  await openLibraryPage(session);
  await openSettingsPage(session, "Backups");
  await clickRowOfPage(session, NEWEST_BACKUP);
  await clickWhenShown(session, RESTORE);
  await session.waitFor(UNDO, ANSWER_TIMEOUT_MS);
}

/** Chooses a folder on the page and waits for the backup that starts there at once. */
async function chooseOnThePage(
  session: Session,
  folder: DocumentsFixture,
): Promise<void> {
  await openSettingsPage(session, "Backups");
  await clickRowOfPage(session, FOLDER_ROW);
  await pickHomeFolder(session, folder.name);
  await waitForStatus(session, locationOf(folder));
}

describeOnEmulator("a folder chosen for backups alone", (appSession) => {
  const folders: DocumentsFixture[] = [];
  let home: DocumentsFixture;

  useSampleLibraryFromFiles(appSession);

  async function newFolder(): Promise<DocumentsFixture> {
    const folder = await createDocumentsFixture("Omnileaf E2E");
    folders.push(folder);
    return folder;
  }

  beforeAll(async () => {
    home = await createDocumentsFixture("Omnileaf Home Test");
    folders.push(home);
    await chooseHome(appSession(), home);
    await call(appSession(), "change_automatic_backups", { settings: DAILY });
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    for (const folder of folders) {
      await folder.remove();
    }
    await clearTestApp();
  });

  test(
    "takes a backup at once, while the library's folders and the older backups stay as they were",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await backUp(session);
      const older = await listed(`${home.path}/Backups`);
      const linked = await call(session, "library_folders");
      const folder = await newFolder();

      await chooseOnThePage(session, folder);
      await session.waitFor(BACKED_UP, ANSWER_TIMEOUT_MS);

      const written = await listed(folder.path);
      expect(written).not.toEqual([]);
      expect(written.filter((name) => !AUTOMATIC_BACKUP.test(name))).toEqual(
        [],
      );
      expect(await listed(`${home.path}/Backups`)).toEqual(older);
      expect(await call(session, "library_folders")).toEqual(linked);
      const recent = await call<RecentBackup[]>(session, "recent_backups");
      expect(recent.map(({ id }) => id.file).sort()).toEqual(written);
      expect(recent.every(({ id }) => id.place === "chosenFolder")).toBe(true);
    },
  );

  test(
    "goes on taking backups after the app was closed, which gives back the access to the folder before",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const before = await newFolder();
      const folder = await newFolder();
      await chooseOnThePage(session, before);
      await chooseOnThePage(session, folder);
      const grantedMeanwhile = await isGranted(before);

      await restartAppAsAndroidWould(session);
      await openLibraryPage(session);
      await waitUntilGivenBack(before);
      const earlier = await listed(folder.path);
      await changeTheLibrary(session);
      const next = await backUp(session);

      expect(grantedMeanwhile).toBe(true);
      expect(await isGranted(folder)).toBe(true);
      expect(await listed(folder.path)).toEqual([...earlier, next].sort());
    },
  );

  test(
    "gives back the access to a folder deleted with a file still unfinished in it",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const before = await newFolder();
      const folder = await newFolder();
      await chooseOnThePage(session, before);
      const { tree } = JSON.parse(await inTheApp(`cat ${CHOSEN}`)) as {
        readonly tree: string;
      };
      await chooseOnThePage(session, folder);
      await session.waitFor(BACKED_UP, ANSWER_TIMEOUT_MS);
      await before.remove();
      await leaveUnfinishedIn(tree);
      const left = (await record()).unfinished;
      const grantedMeanwhile = await isGranted(before);

      await changeTheLibrary(session);
      await backUp(session);
      const leftAfterwards = (await record()).unfinished;
      await restartAppAsAndroidWould(session);
      await openLibraryPage(session);
      await waitUntilGivenBack(before);

      expect(left).toHaveLength(1);
      expect(grantedMeanwhile).toBe(true);
      expect(leftAfterwards).toEqual([]);
      expect(await isGranted(folder)).toBe(true);
    },
  );

  test(
    "leaves the Undo of a restore its copy after another folder is chosen",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const folder = await newFolder();
      const other = await newFolder();
      await chooseOnThePage(session, folder);
      const held = await listed(folder.path);
      const beforeRestore = await changeTheLibrary(session);

      await restoreNewest(session);
      const restoredTo = await sortDirection(session);
      const heldAfterRestore = await listed(folder.path);
      await chooseOnThePage(session, other);
      const isStillGranted = await isGranted(folder);
      await clickWhenShown(session, UNDO);
      await session.waitFor(UNDONE, ANSWER_TIMEOUT_MS);

      expect(restoredTo).not.toBe(beforeRestore);
      expect(heldAfterRestore).toEqual(expect.arrayContaining(held));
      expect(
        heldAfterRestore.filter((name) => SAFETY_COPY.test(name)),
      ).toHaveLength(1);
      expect(isStillGranted).toBe(true);
      expect(await sortDirection(session)).toBe(beforeRestore);
      expect(await listed(folder.path)).toEqual(expect.arrayContaining(held));
    },
  );

  test(
    "stays as it was when the picker is left with Back",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const before = await call<BackupStatus>(session, "automatic_backups");
      await openSettingsPage(session, "Backups");

      await clickRowOfPage(session, FOLDER_ROW);
      await backOutOfThePicker(session);

      expect(await call(session, "automatic_backups")).toEqual(before);
    },
  );

  test(
    "keeps the number of its own backups chosen and every file it did not write",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const folder = await newFolder();
      for (const name of NOT_THIS_APPS) {
        await adbShell("echo", "older", ">", `'${folder.path}/${name}'`);
      }
      await chooseOnThePage(session, folder);
      await call(session, "change_automatic_backups", {
        settings: { ...DAILY, keep: "three" },
      });

      const written = (await listed(folder.path)).filter(
        (name) => !NOT_THIS_APPS.includes(name),
      );
      for (let made = 0; made < RUNS; made += 1) {
        await changeTheLibrary(session);
        written.push(await backUp(session));
      }

      expect(await listed(folder.path)).toEqual(
        [...written.slice(-3), ...NOT_THIS_APPS].sort(),
      );
    },
  );

  test(
    "says when its access went, backs up inside the app meanwhile, and is written to and restored from once chosen again",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const folder = await newFolder();
      await call(session, "change_automatic_backups", { settings: DAILY });
      await chooseOnThePage(session, folder);
      const earlier = await listed(folder.path);

      await putAppInTheBackground(session);
      await clearFolderAccess(session);
      await bringAppBack(session);
      await openLibraryPage(session);
      await changeTheLibrary(session);
      const meanwhile = await call<BackUpNow>(session, "back_up_now");
      await openSettingsPage(session, "Backups");
      await waitForStatus(session, "Couldn’t save to");
      const lost = String(await session.run(STATUS));
      const heldWhileLost = await listed(folder.path);

      await clickRowOfPage(session, CHOOSE_AGAIN);
      await pickHomeFolder(session, folder.name);
      await session.waitUntil(
        "return !(document.querySelector('main [data-backup-status]')?.textContent ?? '').includes('Couldn’t');",
        "the status to say the folder is back",
        ANSWER_TIMEOUT_MS,
      );
      await waitForStatus(session, locationOf(folder));
      const movedOut = await listed(folder.path);
      const kept = await changeTheLibrary(session);
      const second = await backUp(session);
      await changeTheLibrary(session);
      await restoreNewest(session);

      expect(meanwhile).toEqual({ kind: "written", place: "insideApp" });
      expect(lost).toContain(locationOf(folder));
      expect(heldWhileLost).toEqual(earlier);
      expect(movedOut).toEqual(expect.arrayContaining(earlier));
      expect(movedOut.length).toBeGreaterThan(earlier.length + 1);
      expect(await sortDirection(session)).toBe(kept);
      expect(await listed(folder.path)).toEqual(
        expect.arrayContaining([...earlier, second]),
      );
    },
  );
});
