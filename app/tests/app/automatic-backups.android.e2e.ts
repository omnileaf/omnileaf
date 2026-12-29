import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { afterAll, beforeAll, expect, test } from "vitest";

import type {
  AutomaticBackups,
  BackupPlace,
  BackupStatus,
  FailureKind,
  FolderProblemKind,
} from "../../src/lib/ipc/bindings.ts";
import { chooseHome, openLibrarySettings } from "./android-home-fixture.ts";
import { ANDROID_TEST_APP_ID, adbFile, adbShell } from "./android-settings.ts";
import { describeOnEmulator, openLibraryPage } from "./app-session.ts";
import { folderScans, pushBooksToScan } from "./books-to-scan.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  pickSampleLibrary,
  useSampleLibraryFromFiles,
} from "./files-sample-library.ts";
import { followRestartedApp } from "./restarted-app.ts";
import {
  pollUntil,
  pollWhileMoving,
  type Session,
  xpath,
} from "./webdriver.ts";

const JOB_ID = "7002";
const HOME_KEY = 3;
const ADB_TIMEOUT_MS = 60_000;
const RUN_TIMEOUT_MS = 30_000;
const SCAN_TIMEOUT_MS = 180_000;
const SETTLE_MS = 3_000;
const TEST_TIMEOUT_MS = 5 * 60_000;
const NOT_TRANSFERRED = "no_backup";
const RECORD_FILE = "automatic-backup-record.json";
const RECORD = `${NOT_TRANSFERRED}/${RECORD_FILE}`;
const CRASH_NOTE = `${NOT_TRANSFERRED}/automatic-backup-crash.json`;
const NOTED_AT_MS = 4_000_000_000_000;
const READ_STATUS = `return window.__TAURI_INTERNALS__.invoke("automatic_backups").then((status) => JSON.stringify(status));`;
const DUE_MARK = 1;
const SETTINGS = "automatic-backups.json";
/** Together well past the heap an app is given, so the run finishes only if it lets go of each file it has read. */
const LEFT_BEHIND = { files: 40, megabytes: 8 };
const EIGHT_MEGABYTES_OF_ZEROS_BLAKE3 =
  "27ddc0a1d824fa6befe0596ddc0136fc4a1dc060d526800851f87498768b755c";
const PRIVATE_BACKUPS = "backups";
const BACKUP_START = Buffer.from("OMNILEAF-BACKUP\u0000\u0002", "latin1");
const AUTOMATIC_BACKUP =
  /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;

const ADD_FOLDER_BUTTON = xpath("//button[normalize-space()='Add a folder']");

const run = promisify(execFile);

interface BackupRecord {
  readonly lastSuccess: {
    readonly place: BackupPlace;
    readonly file: string;
  } | null;
  readonly checkedAtMs: number | null;
  readonly lastFailure: { readonly kind: FailureKind } | null;
  readonly written: readonly { readonly folder: string | null }[];
  readonly unfinished: readonly object[];
  readonly folderProblem: {
    readonly kind: FolderProblemKind;
    readonly sinceMs: number;
  } | null;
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
async function makeDue(also: Partial<BackupRecord> = {}): Promise<void> {
  const recorded = await asTheApp(`cat ${RECORD}`);
  const due = {
    ...(JSON.parse(recorded) as object),
    ...also,
    checkedAtMs: DUE_MARK,
  };
  const encoded = Buffer.from(JSON.stringify(due)).toString("base64");
  await asTheApp(`echo ${encoded} | base64 -d > ${RECORD}`);
}

function jobState(): Promise<string> {
  return adbShell(
    "cmd",
    "jobscheduler",
    "get-job-state",
    ANDROID_TEST_APP_ID,
    JOB_ID,
  );
}

interface Clearing {
  readonly folder: string;
  readonly session: Session;
}

async function leftToClear({ folder, session }: Clearing): Promise<number> {
  await session.stayOpen();
  return (await listed(folder)).length;
}

/** Runs the job as Android would, then waits for the run to record what it did and for the job to end, since it prunes after that; a run with files to clear up first may take as long as their number goes down. */
async function runTheJob(clearing?: Clearing): Promise<BackupRecord> {
  await adbShell(
    "cmd",
    "jobscheduler",
    "run",
    "-f",
    ANDROID_TEST_APP_ID,
    JOB_ID,
  );
  await pollWhileMoving(
    async () => {
      const recorded = await record();
      const checked = recorded?.checkedAtMs ?? null;
      const ran =
        (checked !== null && checked !== DUE_MARK) ||
        (recorded?.lastFailure ?? null) !== null;
      return ran ? true : undefined;
    },
    async () => (clearing === undefined ? 0 : leftToClear(clearing)),
    RUN_TIMEOUT_MS,
    "the backup job's record",
  );
  return pollUntil(
    async () => ((await jobState()).includes("active") ? undefined : record()),
    RUN_TIMEOUT_MS,
    "the backup job to end",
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
    "keeps what this phone did where a new phone is never given it, and the choices where it is",
    async () => {
      await choose(appSession(), { on: true, every: "day", keep: "seven" });
      await forgetBackups(home);
      await runTheJob();

      const given = (await asTheApp("ls")).split(/\s+/u);
      const keptHere = (await asTheApp(`ls ${NOT_TRANSFERRED}`)).split(/\s+/u);
      const note = Buffer.from(
        JSON.stringify({ atMs: NOTED_AT_MS, firstAtMs: NOTED_AT_MS }),
      ).toString("base64");
      await asTheApp(`echo ${note} | base64 -d > ${CRASH_NOTE}`);
      const status = JSON.parse(
        String(await appSession().run(READ_STATUS)),
      ) as BackupStatus;
      await asTheApp(`rm ${CRASH_NOTE}`);

      expect(keptHere).toContain(RECORD_FILE);
      expect(given).toContain(SETTINGS);
      expect(given).not.toContain(RECORD_FILE);
      expect(status.failure).toEqual({ atMs: NOTED_AT_MS, kind: "crashed" });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "takes over the record an older build kept with the library, once",
    async () => {
      await forgetBackups(home);
      const recorded = await runTheJob();
      await asTheApp(`mv ${RECORD} ${RECORD_FILE}`);

      const status = JSON.parse(
        String(await appSession().run(READ_STATUS)),
      ) as BackupStatus;

      expect(status.lastBackup?.place).toBe("homeBackups");
      expect((await record())?.lastSuccess).toEqual(recorded.lastSuccess);
      expect((await asTheApp("ls")).split(/\s+/u)).not.toContain(RECORD_FILE);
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
    "never deletes a file saved over one of its backups",
    async () => {
      await choose(appSession(), { on: true, every: "day", keep: "three" });
      await forgetBackups(home);
      const folder = `${home?.path ?? ""}/Backups`;

      const written: string[] = [];
      for (let run = 0; run < 5; run += 1) {
        if (run > 0) {
          await changeTheLibrary(appSession());
          await makeDue();
        }
        const recorded = await runTheJob();
        written.push(recorded.lastSuccess?.file ?? "");
        if (run === 2) {
          await adbShell(
            "echo",
            "mine",
            ">",
            `'${folder}/${written[0] ?? ""}'`,
          );
        }
      }

      expect(await listed(folder)).toEqual(
        written.filter((_, run) => run !== 1).sort(),
      );
      expect(await adbShell("cat", `'${folder}/${written[0] ?? ""}'`)).toBe(
        "mine",
      );
      expect((await record())?.lastFailure).toBeNull();
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "reads more than fits in the app's memory in one run, one file at a time",
    async () => {
      await forgetBackups(home);
      const folder = `${home?.path ?? ""}/Backups`;
      const first = await runTheJob();
      const names = Array.from(
        { length: LEFT_BEHIND.files },
        (_, file) => `left-${String(file)}.omnileaf-backup.partial`,
      );
      await adbShell(
        `for file in ${names.join(" ")}; do head -c ${String(LEFT_BEHIND.megabytes)}M /dev/zero > '${folder}'/$file; done`,
      );
      await changeTheLibrary(appSession());
      await makeDue({
        unfinished: names.map((file) => ({
          place: "homeBackups",
          folder: first.written[0]?.folder ?? null,
          file,
          atMs: DUE_MARK,
          size: LEFT_BEHIND.megabytes * 1024 * 1024,
          digest: EIGHT_MEGABYTES_OF_ZEROS_BLAKE3,
        })),
      });

      const recorded = await runTheJob({ folder, session: appSession() });

      expect(recorded.unfinished).toEqual([]);
      expect(await listed(folder)).toEqual(
        [first.lastSuccess?.file, recorded.lastSuccess?.file].sort(),
      );
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "gives a backup its name again when a power cut undid the renaming",
    async () => {
      await forgetBackups(home);
      const folder = `${home?.path ?? ""}/Backups`;
      const first = await runTheJob();
      const file = first.lastSuccess?.file ?? "";
      await adbShell(
        "mv",
        `'${folder}/${file}'`,
        `'${folder}/${file}.partial'`,
      );
      await makeDue();

      const recorded = await runTheJob();

      expect(await listed(folder)).toEqual([file]);
      expect(recorded.lastSuccess).toEqual(first.lastSuccess);
      expect(recorded.unfinished).toEqual([]);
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
          const shown = await folderScans(appSession());
          return shown.includes('"running"') ? shown : undefined;
        },
        SCAN_TIMEOUT_MS,
        "the scan to start",
      );
      const recorded = await runTheJob();
      const scanned = await pollUntil(
        async () => {
          const shown = await folderScans(appSession());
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
    "backs up inside the app while the home folder is moved away, and moves that backup into it once it is back",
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
      const leftInside = await asTheApp(`ls ${PRIVATE_BACKUPS}`);

      expect(away.lastSuccess?.place).toBe("insideApp");
      expect(away.folderProblem?.kind).toBe("unreachable");
      expect(inside.split(/\r?\n/u)).toEqual([away.lastSuccess?.file]);
      expect(back.lastSuccess?.place).toBe("homeBackups");
      expect(back.lastSuccess?.file).toBe(away.lastSuccess?.file);
      expect(back.folderProblem).toBeNull();
      expect(await listed(`${path}/Backups`)).toEqual([back.lastSuccess?.file]);
      expect(leftInside).toBe("");
    },
    TEST_TIMEOUT_MS,
  );
});
