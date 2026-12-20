import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32, deflateSync } from "node:zlib";

import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, expect, test } from "vitest";

import type {
  AutomaticBackups,
  BackupPlace,
  FailureKind,
  FolderProblemKind,
} from "../../src/lib/ipc/bindings.ts";
import { ANDROID_TEST_APP_ID, adbFile, adbShell } from "./android-settings.ts";
import {
  describeOnEmulator,
  mainNavigationLink,
  openLibraryPage,
} from "./app-session.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  pickSampleLibrary,
  useSampleLibraryFromFiles,
} from "./files-sample-library.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { type Session, pollUntil, xpath } from "./webdriver.ts";

const JOB_ID = "7002";
const HOME_KEY = 3;
const ADB_TIMEOUT_MS = 60_000;
const RUN_TIMEOUT_MS = 30_000;
const PICKER_TIMEOUT_MS = 30_000;
const FOLDER_LISTED_TIMEOUT_MS = 5_000;
const MOVE_TIMEOUT_MS = 60_000;
const SCAN_TIMEOUT_MS = 180_000;
const SETTLE_MS = 3_000;
const TEST_TIMEOUT_MS = 5 * 60_000;
const SCANNED_SERIES = 30;
const BOOKS_PER_SERIES = 10;
const PAGE_SIDE = 64;
const READ_SCANS = `return window.__TAURI_INTERNALS__.invoke("library_folder_scans").then((scans) => JSON.stringify(scans));`;
const RECORD = "automatic-backup-record.json";
const DUE_MARK = 1;
const SETTINGS = "automatic-backups.json";
const PRIVATE_BACKUPS = "backups";
const BACKUP_START = Buffer.from("OMNILEAF-BACKUP\u0000\u0002", "latin1");
const AUTOMATIC_BACKUP =
  /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;

const SETTINGS_LINK = mainNavigationLink("Settings");
const LIBRARY_SETTINGS_LINK = xpath("//main//a[@href='/settings/library']");
const ADD_FOLDER_BUTTON = xpath("//button[normalize-space()='Add a folder']");
const HOME_FOLDER_ROW = xpath(
  "//main//button[@aria-labelledby][@aria-describedby]",
);
const DOCUMENTS_FOLDER = xpath("//*[@text='Documents']");
const USE_THIS_FOLDER = xpath(
  "//*[@text='Use this folder' or @text='USE THIS FOLDER']",
);
const ALLOW_ACCESS = xpath("//*[@resource-id='android:id/button1']");

const run = promisify(execFile);

interface BackupRecord {
  readonly lastSuccess: {
    readonly place: BackupPlace;
    readonly file: string;
  } | null;
  readonly checkedAtMs: number | null;
  readonly lastFailure: { readonly kind: FailureKind } | null;
  readonly folderProblem: {
    readonly kind: FolderProblemKind;
    readonly sinceMs: number;
  } | null;
}

async function adb(...args: readonly string[]): Promise<void> {
  await run("adb", args, { timeout: ADB_TIMEOUT_MS });
}

async function asTheApp(command: string): Promise<string> {
  const { stdout } = await run(
    "adb",
    ["shell", "run-as", ANDROID_TEST_APP_ID, "sh", "-c", `'${command}'`],
    { timeout: ADB_TIMEOUT_MS },
  );
  return stdout.trim();
}

async function record(): Promise<BackupRecord | undefined> {
  const saved = await asTheApp(`cat ${RECORD} 2>/dev/null || true`);
  return saved === "" ? undefined : (JSON.parse(saved) as BackupRecord);
}

/** Forgets the last backup, so the next run is due and nothing it compares with is left. */
async function forgetBackups(
  home: DocumentsFixture | undefined,
): Promise<void> {
  await asTheApp(`rm -rf ${RECORD} ${PRIVATE_BACKUPS}`);
  if (home !== undefined) {
    await adbShell("rm", "-rf", `'${home.path}/Backups'`);
  }
}

async function listed(folder: string): Promise<string[]> {
  const names = await adbShell(`ls '${folder}' 2>/dev/null || true`);
  return names === "" ? [] : names.split(/\r?\n/u).sort();
}

/** Marks the last check long past, so the next run is due without forgetting what it backed up. */
async function makeDue(): Promise<void> {
  const recorded = await asTheApp(`cat ${RECORD}`);
  const due = { ...(JSON.parse(recorded) as object), checkedAtMs: DUE_MARK };
  const encoded = Buffer.from(JSON.stringify(due)).toString("base64");
  await asTheApp(`echo ${encoded} | base64 -d > ${RECORD}`);
}

/** Runs the job as Android would, then waits for the run to record what it did. */
async function runTheJob(): Promise<BackupRecord> {
  await adbShell(
    "cmd",
    "jobscheduler",
    "run",
    "-f",
    ANDROID_TEST_APP_ID,
    JOB_ID,
  );
  return pollUntil(
    async () => {
      const recorded = await record();
      const checked = recorded?.checkedAtMs ?? null;
      const ran =
        (checked !== null && checked !== DUE_MARK) ||
        (recorded?.lastFailure ?? null) !== null;
      return ran ? recorded : undefined;
    },
    RUN_TIMEOUT_MS,
    "the backup job's record",
  );
}

/** Puts the app away, lets the backup that leaving starts finish, and stops its process the way Android does for an app in the background. */
async function closeTheApp(
  session: Session,
  home: DocumentsFixture | undefined,
): Promise<void> {
  await session.runMobileCommand("pressKey", { keycode: HOME_KEY });
  await new Promise((settled) => setTimeout(settled, SETTLE_MS));
  await forgetBackups(home);
  await adbShell("am", "kill", ANDROID_TEST_APP_ID);
  await pollUntil(
    async () =>
      (await adbShell(`pidof ${ANDROID_TEST_APP_ID} || true`)) === ""
        ? true
        : undefined,
    RUN_TIMEOUT_MS,
    "the app's process to stop",
  );
}

async function reopenTheApp(session: Session): Promise<void> {
  await session.runMobileCommand("activateApp", { appId: ANDROID_TEST_APP_ID });
  await followRestartedApp(session);
  await openLibraryPage(session);
}

/** The picker opens at the top of the storage on some phones and in Documents on others, and it asks for the grant before it hands the tree back. */
async function pickHomeFolder(session: Session, name: string): Promise<void> {
  const pickedFolder = xpath(`//*[@text='${name}']`);
  await session.inNativeContext(async () => {
    const shown = await session.findWithin(
      pickedFolder,
      FOLDER_LISTED_TIMEOUT_MS,
    );
    if (shown === undefined) {
      await (
        await session.waitFor(DOCUMENTS_FOLDER, PICKER_TIMEOUT_MS)
      ).click();
    }
    await (await session.waitFor(pickedFolder, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(USE_THIS_FOLDER, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(ALLOW_ACCESS, PICKER_TIMEOUT_MS)).click();
  });
}

async function openLibrarySettings(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await (await session.waitFor(LIBRARY_SETTINGS_LINK)).click();
}

async function chooseHome(
  session: Session,
  home: DocumentsFixture,
): Promise<void> {
  await openLibrarySettings(session);
  await (await session.waitFor(HOME_FOLDER_ROW)).click();
  await pickHomeFolder(session, home.name);
  await session.waitFor(
    xpath(
      `//main//code[contains(normalize-space(), '› Documents › ${home.name}')]`,
    ),
    MOVE_TIMEOUT_MS,
  );
  await openLibraryPage(session);
}

/** Turns the library's sort direction over, a change a backup holds. */
async function changeTheLibrary(session: Session): Promise<void> {
  await session.run(
    `return window.__TAURI_INTERNALS__.invoke("library_listing").then((listing) => window.__TAURI_INTERNALS__.invoke("set_library_listing", { listing: { ...listing, sort: { ...listing.sort, direction: listing.sort.direction === "ascending" ? "descending" : "ascending" } } })).then(() => true);`,
  );
}

async function choose(
  session: Session,
  settings: AutomaticBackups,
): Promise<void> {
  await session.run(
    `return window.__TAURI_INTERNALS__.invoke("change_automatic_backups", { settings: ${JSON.stringify(settings)} }).then(() => true);`,
  );
}

function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, check]);
}

function grey(level: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(PAGE_SIDE, 0);
  header.writeUInt32BE(PAGE_SIDE, 4);
  header.writeUInt8(8, 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(PAGE_SIDE, level)]);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk(
      "IDAT",
      deflateSync(Buffer.concat(Array.from({ length: PAGE_SIDE }, () => row))),
    ),
    chunk("IEND", new Uint8Array()),
  ]);
}

function book(series: number, volume: number): Uint8Array {
  return zipSync({
    "ComicInfo.xml": strToU8(
      `<?xml version="1.0"?><ComicInfo><Series>Scanned Series ${String(series)}</Series><Volume>${String(volume)}</Volume></ComicInfo>`,
    ),
    "001.png": grey((series * BOOKS_PER_SERIES + volume) % 256),
  });
}

/** What the library's folder scans are doing, as the interface reads them. */
async function scans(session: Session): Promise<string> {
  return String(await session.run(READ_SCANS));
}

/** Pushes a folder of a few hundred small books, so a scan of it lasts while backups run beside it. */
async function pushBooksToScan(fixture: DocumentsFixture): Promise<string> {
  const name = "Books to scan";
  const local = await mkdtemp(join(tmpdir(), "omnileaf-scan-"));
  try {
    for (let series = 1; series <= SCANNED_SERIES; series += 1) {
      const folder = join(local, name, `Scanned Series ${String(series)}`);
      await mkdir(folder, { recursive: true });
      for (let volume = 1; volume <= BOOKS_PER_SERIES; volume += 1) {
        await writeFile(
          join(
            folder,
            `Scanned Series ${String(series)} v${String(volume)}.cbz`,
          ),
          book(series, volume),
        );
      }
    }
    await adb("push", join(local, name), fixture.path);
  } finally {
    await rm(local, { recursive: true, force: true });
  }
  return name;
}

describeOnEmulator("automatic backups", (appSession) => {
  let home: DocumentsFixture | undefined;
  let books: DocumentsFixture | undefined;

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    home = await createDocumentsFixture("Omnileaf Home Test");
    await chooseHome(appSession(), home);
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await forgetBackups(home).catch(() => undefined);
    await asTheApp(`rm -f ${SETTINGS}`).catch(() => undefined);
    await home?.remove();
    await books?.remove();
  });

  test(
    "writes a backup into the home folder's Backups from the job while the app is closed",
    async () => {
      await closeTheApp(appSession(), home);

      const recorded = await runTheJob();
      const backups = await listed(`${home?.path ?? ""}/Backups`);
      const written = await adbFile(
        `${home?.path ?? ""}/Backups/${backups[0] ?? ""}`,
      );
      await reopenTheApp(appSession());

      expect(recorded.lastSuccess?.place).toBe("homeBackups");
      expect(backups).toEqual([recorded.lastSuccess?.file]);
      expect(backups[0]).toMatch(AUTOMATIC_BACKUP);
      expect(written.subarray(0, BACKUP_START.length)).toEqual(BACKUP_START);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "keeps only the number of its own backups chosen and never deletes a file it did not write",
    async () => {
      await choose(appSession(), { on: true, every: "day", keep: "three" });
      await forgetBackups(home);
      const folder = `${home?.path ?? ""}/Backups`;
      const notWritten = [
        "omnileaf-2026-01-01-0900.omnileaf-backup",
        "omnileaf-before-restore-2026-01-01-0900.omnileaf-backup",
        "notes.txt",
      ];
      await adbShell("mkdir", "-p", `'${folder}'`);
      for (const name of notWritten) {
        await adbShell("echo", "older", ">", `'${folder}/${name}'`);
      }

      const written: string[] = [];
      for (let run = 0; run < 5; run += 1) {
        if (run > 0) {
          await changeTheLibrary(appSession());
          await makeDue();
        }
        const recorded = await runTheJob();
        written.push(recorded.lastSuccess?.file ?? "");
      }
      const kept = await listed(folder);

      expect(kept).toEqual([...written.slice(2), ...notWritten].sort());
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "backs up beside a scan without blocking it or failing",
    async () => {
      books = await createDocumentsFixture("Omnileaf E2E");
      const name = await pushBooksToScan(books);
      await forgetBackups(home);
      await openLibrarySettings(appSession());
      await (await appSession().waitFor(ADD_FOLDER_BUTTON)).click();

      await pickSampleLibrary(appSession(), { name, parent: books.name });
      const scanning = await pollUntil(
        async () => {
          const shown = await scans(appSession());
          return shown.includes('"running"') ? shown : undefined;
        },
        SCAN_TIMEOUT_MS,
        "the scan to start",
      );
      const recorded = await runTheJob();
      const scanned = await pollUntil(
        async () => {
          const shown = await scans(appSession());
          return shown.includes('"running"') ? undefined : shown;
        },
        SCAN_TIMEOUT_MS,
        "the scan to finish",
      );
      await openLibraryPage(appSession());

      expect(scanning).toContain('"running"');
      expect(recorded.lastFailure).toBeNull();
      expect(recorded.lastSuccess?.place).toBe("homeBackups");
      expect(scanned).toContain('"finished"');
      expect(scanned).not.toContain('"failed"');
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "backs up an unchanged library again once its backups are deleted",
    async () => {
      await forgetBackups(home);
      const first = await runTheJob();
      await adbShell(
        "rm",
        "-f",
        `'${home?.path ?? ""}/Backups/${first.lastSuccess?.file ?? ""}'`,
      );
      await makeDue();

      const again = await runTheJob();
      const backups = await listed(`${home?.path ?? ""}/Backups`);

      expect(again.lastSuccess?.place).toBe("homeBackups");
      expect(backups).toEqual([again.lastSuccess?.file]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "backs up inside the app while the home folder is moved away, and into it again once it is back",
    async () => {
      const path = home?.path ?? "";
      await forgetBackups(home);
      await adbShell("mv", `'${path}'`, `'${path} moved away'`);
      let away: BackupRecord;
      let inside: string;
      try {
        away = await runTheJob();
        inside = await asTheApp(`ls ${PRIVATE_BACKUPS}`);
      } finally {
        await adbShell("mv", `'${path} moved away'`, `'${path}'`);
      }
      await makeDue();

      const back = await runTheJob();

      expect(away.lastSuccess?.place).toBe("insideApp");
      expect(away.folderProblem?.kind).toBe("unreachable");
      expect(inside.split(/\r?\n/u)).toEqual([away.lastSuccess?.file]);
      expect(back.lastSuccess?.place).toBe("homeBackups");
      expect(back.folderProblem).toBeNull();
      expect(await listed(`${path}/Backups`)).toEqual([back.lastSuccess?.file]);
    },
    TEST_TIMEOUT_MS,
  );
});
