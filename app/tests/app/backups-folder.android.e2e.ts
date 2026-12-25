import { afterAll, beforeAll, expect, test } from "vitest";

import type {
  AutomaticBackups,
  BackUpNow,
  BackupStatus,
  ChosenBackup,
  RecentBackup,
  RestoreOutcome,
} from "../../src/lib/ipc/bindings.ts";
import { chooseHome, pickHomeFolder } from "./android-home-fixture.ts";
import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { bringAppBack, putAppInTheBackground } from "./app-in-background.ts";
import {
  clickRowOfPage,
  describeOnEmulator,
  openLibraryPage,
  openSettingsPage,
} from "./app-session.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import { backOutOfThePicker } from "./documents-picker.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { clearFolderAccess } from "./folder-access.ts";
import { type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 5 * 60_000;
const ANSWER_TIMEOUT_MS = 60_000;
const RUNS = 5;
const FOLDER_ROW = xpath("//main//button[.//*[normalize-space()='Folder']]");
const BACK_UP_NOW = xpath("//main//button[normalize-space()='Back up now']");
const BACKED_UP = xpath("//*[normalize-space()='Backed up']");
const CHOOSE_AGAIN = xpath(
  "//main//button[normalize-space()='Choose the folder again']",
);
const STATUS =
  "return document.querySelector('main [data-backup-status]')?.textContent ?? '';";
const AUTOMATIC_BACKUP =
  /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;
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

/** Turns the library's sort direction over, a change a backup holds, and answers the direction it has now. */
async function changeTheLibrary(session: Session): Promise<string> {
  const listing = await call<{ sort: { direction: string } }>(
    session,
    "library_listing",
  );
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
    await adbShell("pm", "clear", ANDROID_TEST_APP_ID);
  });

  test(
    "takes the next backup, while the library's folders and the older backups stay as they were",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const older = await backUp(session);
      const linked = await call(session, "library_folders");
      const folder = await newFolder();

      await chooseOnThePage(session, folder);
      const recentAtFirst = await call<RecentBackup[]>(
        session,
        "recent_backups",
      );
      await clickRowOfPage(session, BACK_UP_NOW);
      await session.waitFor(BACKED_UP, ANSWER_TIMEOUT_MS);

      const written = await listed(folder.path);
      expect(recentAtFirst).toEqual([]);
      expect(written).toEqual([expect.stringMatching(AUTOMATIC_BACKUP)]);
      expect(await listed(`${home.path}/Backups`)).toEqual([older]);
      expect(await call(session, "library_folders")).toEqual(linked);
      expect(await call(session, "recent_backups")).toEqual([
        expect.objectContaining({
          id: { place: "chosenFolder", file: written[0] },
        }),
      ]);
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

      const written: string[] = [];
      for (let made = 0; made < RUNS; made += 1) {
        await changeTheLibrary(session);
        written.push(await backUp(session));
      }

      expect(await listed(folder.path)).toEqual(
        [...written.slice(2), ...NOT_THIS_APPS].sort(),
      );
    },
  );

  test(
    "says when its access went, backs up inside the app meanwhile, and is written to and restored from once chosen again",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const folder = await newFolder();
      await chooseOnThePage(session, folder);
      const first = await backUp(session);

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
      const kept = await changeTheLibrary(session);
      const second = await backUp(session);
      await changeTheLibrary(session);
      const chosen = await call<ChosenBackup>(session, "choose_recent_backup", {
        id: { place: "chosenFolder", file: second },
      });
      if (chosen.kind !== "preview") {
        throw new Error(`expected the backup to open, got ${chosen.kind}`);
      }
      const restored = await call<RestoreOutcome>(session, "restore_backup", {
        handle: chosen.handle,
      });
      const listing = await call<{ sort: { direction: string } }>(
        session,
        "library_listing",
      );

      expect(meanwhile).toEqual({ kind: "written", place: "insideApp" });
      expect(lost).toContain(locationOf(folder));
      expect(heldWhileLost).toEqual([first]);
      expect(restored.kind).toBe("restored");
      expect(listing.sort.direction).toBe(kept);
      expect(await listed(folder.path)).toEqual(
        expect.arrayContaining([first, second]),
      );
    },
  );
});
