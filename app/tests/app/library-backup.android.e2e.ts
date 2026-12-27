import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual, promisify } from "node:util";

import { afterAll, expect, test } from "vitest";

import type {
  BackUpNow,
  BackupStatus,
  BackupWorkList,
  FolderPage,
  LibraryListing,
  SeriesLabels,
  SeriesPage,
  ChosenBackup,
  OpenedBackup,
  RecentBackup,
  RestoreOutcome,
  SavedCopy,
  UndoOutcome,
} from "../../src/lib/ipc/bindings.ts";
import { chooseHome, pickHomeFolder } from "./android-home-fixture.ts";
import { ANDROID_TEST_APP_ID, adbFile, adbShell } from "./android-settings.ts";
import {
  clickRowOfPage,
  clickWhenShown,
  describeOnEmulator,
  onPhysicalDevice,
  openLibraryPage,
  openSettingsPage,
} from "./app-session.ts";
import {
  createDocumentsFixture,
  withDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  backOutOfThePicker,
  openInPicker,
  saveInPicker,
  saveOverInPicker,
} from "./documents-picker.ts";
import {
  addSampleLibraryFromFiles,
  useSampleLibraryFromFiles,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import { finishFirstLaunchIfShown } from "./first-launch.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { type Locator, pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const ADB_TIMEOUT_MS = 30_000;
const ANSWER_TIMEOUT_MS = 60_000;
const LIBRARY_HEADING = xpath("//h1[normalize-space()='Library']");
const PASSWORD = "sample password";
const FIRST_SHELF = "Backup shelf 01";
const SECOND_SHELF = "Backup shelf 02";
const NOT_A_BACKUP = "Not a backup.omnileaf-backup";
const BACKUP_START = Buffer.from("OMNILEAF-BACKUP\u0000\u0002", "latin1");
const SAVED_COPY =
  /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;
const APP_FILES_WRITTEN =
  "rm -f backups/omnileaf-* no_backup/automatic-backup-record.json no_backup/restore-note.json restored-folders.json";

const BACK_UP_NOW = xpath("//main//button[normalize-space()='Back up now']");
const BACKED_UP = xpath("//*[normalize-space()='Backed up']");
const READ_THE_PAGE = `return (() => {
  const status = document.querySelector("main [data-backup-status]");
  const recent = [...document.querySelectorAll("main section")].find(
    (section) => section.querySelector("h2")?.textContent?.trim() === "Recent",
  );
  return JSON.stringify({
    status: status?.textContent?.replace(/\\s+/gu, " ").trim() ?? "",
    recent: [...(recent?.querySelectorAll("[data-backup-at]") ?? [])].map(
      (row) => Number(row.getAttribute("data-backup-at")),
    ),
  });
})();`;

const run = promisify(execFile);

/** Starts a command that waits on a system picker and keeps its answer on the page, since the picker holds it far longer than a script may run. */
function started(command: string, args: object = {}): string {
  return `window.__backupAnswer = undefined;
    window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(
      (answer) => { window.__backupAnswer = JSON.stringify({ answer }); },
      (error) => { window.__backupAnswer = JSON.stringify({ error }); },
    );
    return true;`;
}

const ANSWER = "return window.__backupAnswer ?? null;";

function invoked(command: string, args: object = {}): string {
  return `return window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then((answer) => JSON.stringify(answer));`;
}

const SHELF_A_SERIES = (name: string) => `return (async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const listing = await invoke("library_listing");
  const [series] = (await invoke("library_series", { after: null, listing })).series;
  await invoke("label_series", {
    series: [series.id],
    changes: {
      categoriesAdded: [],
      categoriesRemoved: [],
      categoriesCreated: [${JSON.stringify(name)}],
      tagsAdded: [],
      tagsRemoved: [],
    },
  });
  return series.id;
})();`;

const CATEGORY_NAMES = `return window.__TAURI_INTERNALS__.invoke("library_categories")
  .then((categories) => JSON.stringify(categories.map(({ name }) => name).sort()));`;

async function answerOf<T>(session: Session): Promise<T> {
  const answered = await pollUntil(
    async () => {
      const text = await session.run(ANSWER);
      return typeof text === "string" ? text : undefined;
    },
    ANSWER_TIMEOUT_MS,
    "the backup command's answer",
  );
  const parsed = JSON.parse(answered) as { answer?: T; error?: unknown };
  if (parsed.error !== undefined) {
    throw new Error(`the command failed: ${JSON.stringify(parsed.error)}`);
  }
  return parsed.answer as T;
}

async function call<T>(
  session: Session,
  command: string,
  args: object = {},
): Promise<T> {
  return JSON.parse(String(await session.run(invoked(command, args)))) as T;
}

async function categories(session: Session): Promise<string[]> {
  return JSON.parse(String(await session.run(CATEGORY_NAMES))) as string[];
}

async function listed(folder: DocumentsFixture): Promise<string[]> {
  const names = await adbShell(`ls '${folder.path}' 2>/dev/null || true`);
  return names === "" ? [] : names.split(/\r?\n/u).sort();
}

async function saveCopyInto(
  session: Session,
  folder: DocumentsFixture,
  password: string | null,
): Promise<SavedCopy> {
  await session.run(started("save_backup_copy", { password }));
  await saveInPicker(session, folder.name);
  return answerOf<SavedCopy>(session);
}

async function chooseIn(
  session: Session,
  folder: DocumentsFixture,
  file: string,
): Promise<ChosenBackup> {
  await session.run(started("choose_backup"));
  await openInPicker(session, folder.name, file);
  return answerOf<ChosenBackup>(session);
}

async function putNotABackupIn(folder: DocumentsFixture): Promise<void> {
  const local = await mkdtemp(join(tmpdir(), "omnileaf-not-a-backup-"));
  try {
    const file = join(local, NOT_A_BACKUP);
    await writeFile(file, "These are not the bytes of a library backup.\n");
    await run("adb", ["push", file, folder.path], { timeout: ADB_TIMEOUT_MS });
  } finally {
    await rm(local, { recursive: true, force: true });
  }
}

describeOnEmulator("backups made and restored by hand", (appSession) => {
  const folders: DocumentsFixture[] = [];

  useSampleLibraryFromFiles(appSession);

  async function newFolder(): Promise<DocumentsFixture> {
    const folder = await createDocumentsFixture("Omnileaf E2E");
    folders.push(folder);
    return folder;
  }

  afterAll(async () => {
    for (const folder of folders) {
      await folder.remove();
    }
    await run(
      "adb",
      [
        "shell",
        "run-as",
        ANDROID_TEST_APP_ID,
        "sh",
        "-c",
        `'${APP_FILES_WRITTEN}'`,
      ],
      { timeout: ADB_TIMEOUT_MS },
    ).catch(() => undefined);
  });

  test(
    "saves a copy through the system's Save picker and says where it went",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();

      const saved = await saveCopyInto(appSession(), folder, null);

      const files = await listed(folder);
      expect(saved).toEqual({
        kind: "saved",
        provider: "Internal storage",
        folder: folder.name,
      });
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(SAVED_COPY);
      const written = await adbFile(`${folder.path}/${files[0] ?? ""}`);
      expect(written.subarray(0, BACKUP_START.length)).toEqual(BACKUP_START);
    },
  );

  test(
    "a Save picker left with Back saves nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();

      await appSession().run(started("save_backup_copy", { password: null }));
      await backOutOfThePicker(appSession());

      expect(await answerOf<SavedCopy>(appSession())).toEqual({
        kind: "cancelled",
      });
      expect(await listed(folder)).toEqual([]);
    },
  );

  test(
    "restores a copy saved with a password after asking for it, then undoes the restore",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();
      await appSession().run(SHELF_A_SERIES(FIRST_SHELF));
      const saved = await saveCopyInto(appSession(), folder, PASSWORD);
      expect(saved.kind).toBe("saved");
      const [file = ""] = await listed(folder);
      await appSession().run(SHELF_A_SERIES(SECOND_SHELF));
      const before = await categories(appSession());

      const chosen = await chooseIn(appSession(), folder, file);
      if (chosen.kind !== "needsPassword") {
        throw new Error(
          `a sealed copy should ask for its password: ${chosen.kind}`,
        );
      }
      const wrong = await call<OpenedBackup>(
        appSession(),
        "open_sealed_backup",
        {
          handle: chosen.handle,
          password: "another password",
        },
      );
      const opened = await call<OpenedBackup>(
        appSession(),
        "open_sealed_backup",
        {
          handle: chosen.handle,
          password: PASSWORD,
        },
      );
      const restored = await call<RestoreOutcome>(
        appSession(),
        "restore_backup",
        {
          handle: chosen.handle,
        },
      );
      const afterRestore = await categories(appSession());
      const recent = await call<RecentBackup[]>(appSession(), "recent_backups");

      expect(wrong).toEqual({ kind: "wrongPassword" });
      expect(
        opened.kind === "preview" && opened.preview.holds?.categories,
      ).toBe(1);
      expect(opened.kind === "preview" && opened.preview.device).toBe(
        await adbShell("getprop", "ro.product.model"),
      );
      expect(afterRestore).toEqual([FIRST_SHELF]);
      if (restored.kind !== "restored") {
        throw new Error(`the restore should have finished: ${restored.kind}`);
      }
      expect(recent).toContainEqual(
        expect.objectContaining({
          id: restored.safetyCopy?.id,
          kind: "beforeRestoring",
        }),
      );

      const undone = await call<UndoOutcome>(appSession(), "undo_restore", {
        safetyCopy: restored.safetyCopy,
      });

      expect(undone).toBe("undone");
      expect(await categories(appSession())).toEqual(before);
    },
  );

  test(
    "refuses a file that is not a backup and changes nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const folder = await newFolder();
      await putNotABackupIn(folder);
      const before = await categories(appSession());

      const chosen = await chooseIn(appSession(), folder, NOT_A_BACKUP);

      expect(chosen).toEqual({ kind: "refused", refusal: "notABackup" });
      expect(await categories(appSession())).toEqual(before);
    },
  );

  test(
    "an Open picker left with Back chooses nothing",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await appSession().run(started("choose_backup"));
      await backOutOfThePicker(appSession());

      expect(await answerOf<ChosenBackup>(appSession())).toEqual({
        kind: "cancelled",
      });
    },
  );

  test(
    "backs up by hand from Settings › Backups and shows that backup on the page",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await openSettingsPage(session, "Backups");

      const before = await call<RecentBackup[]>(session, "recent_backups");
      await clickWhenShown(session, BACK_UP_NOW);
      await session.waitFor(BACKED_UP, ANSWER_TIMEOUT_MS);
      const after = await call<RecentBackup[]>(session, "recent_backups");
      const made = after.find(
        (backup) =>
          backup.kind === "automatic" &&
          !before.some(
            ({ id }) =>
              id.file === backup.id.file && id.place === backup.id.place,
          ),
      );
      expect(made).toBeDefined();

      const page = await pollUntil(
        async () => {
          const read = JSON.parse(String(await session.run(READ_THE_PAGE))) as {
            status: string;
            recent: number[];
          };
          return made !== undefined && read.recent.includes(made.atMs)
            ? read
            : undefined;
        },
        ANSWER_TIMEOUT_MS,
        "the backup listed under Recent",
      );
      expect(page.status).toMatch(/^Last backup Today, /u);
    },
  );

  test(
    "backs up now and opens that backup again from Recent without a picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const written = await call<BackUpNow>(appSession(), "back_up_now");
      const recent = await call<RecentBackup[]>(appSession(), "recent_backups");
      const automatic = recent.find((backup) => backup.kind === "automatic");
      if (written.kind !== "written" || automatic === undefined) {
        throw new Error(
          `a backup should have been written and listed: ${written.kind}`,
        );
      }

      const chosen = await call<ChosenBackup>(
        appSession(),
        "choose_recent_backup",
        {
          id: automatic.id,
        },
      );

      expect(automatic.id.place).toBe(written.place);
      expect(chosen.kind).toBe("preview");
      if (chosen.kind === "preview") {
        await call<null>(appSession(), "discard_chosen_backup", {
          handle: chosen.handle,
        });
      }
    },
  );
});

const SAFETY_COPY =
  /^omnileaf-before-restore-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;

async function exportedFile(
  session: Session,
  folder: DocumentsFixture,
): Promise<string> {
  expect((await saveCopyInto(session, folder, null)).kind).toBe("saved");
  const files = await listed(folder);
  const [file] = files;
  expect(files).toHaveLength(1);
  if (file === undefined || !SAVED_COPY.test(file)) {
    throw new Error("the picker did not save the expected test backup");
  }
  return file;
}

async function confirmRestore(
  session: Session,
  handle: string,
): Promise<Extract<RestoreOutcome, { kind: "restored" }>> {
  const restored = await call<RestoreOutcome>(session, "restore_backup", {
    handle,
  });
  if (restored.kind !== "restored") {
    throw new Error(
      `expected the test backup to restore, got ${restored.kind}`,
    );
  }
  return restored;
}

async function reopenTestApp(session: Session): Promise<void> {
  await session.runMobileCommand("activateApp", { appId: ANDROID_TEST_APP_ID });
  await followRestartedApp(session);
}

async function restartTestApp(session: Session): Promise<void> {
  await reopenTestApp(session);
  await finishFirstLaunchIfShown(session);
  await openLibraryPage(session);
}

/** What a save works from, whose loss fails the save with the picked document already chosen. */
async function deleteTheStagedCopy(): Promise<void> {
  await adbShell(
    "run-as",
    ANDROID_TEST_APP_ID,
    "sh",
    "-c",
    "'rm cache/backup-transfers/*'",
  );
}

async function restoreFrom(
  session: Session,
  folder: DocumentsFixture,
  file: string,
): Promise<string[]> {
  const chosen = await chooseIn(session, folder, file);
  if (chosen.kind !== "preview") {
    throw new Error(`expected a preview of the backup, got ${chosen.kind}`);
  }
  await confirmRestore(session, chosen.handle);
  return categories(session);
}

describeOnEmulator("saving over an older backup", (appSession) => {
  test(
    "keeps the older backup when the save fails, and replaces it once the new one is whole",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf Home Test", async (home) => {
          const session = appSession();
          await addSampleLibraryFromFiles(session, sample);
          await chooseHome(session, home);
          const first = `First shelf ${home.id}`;
          const second = `Second shelf ${home.id}`;
          const third = `Third shelf ${home.id}`;
          await session.run(SHELF_A_SERIES(first));
          expect((await saveCopyInto(session, home, null)).kind).toBe("saved");
          const before = await listed(home);
          const file = before.find((name) => SAVED_COPY.test(name)) ?? "";
          const older = await adbFile(`${home.path}/${file}`);
          await session.run(SHELF_A_SERIES(second));

          await session.run(started("save_backup_copy", { password: null }));
          await saveOverInPicker(session, home.name, file, deleteTheStagedCopy);

          expect(await answerOf<SavedCopy>(session)).toEqual({
            kind: "failed",
            failure: "unwritable",
          });
          expect(await listed(home)).toEqual(before);
          expect(await adbFile(`${home.path}/${file}`)).toEqual(older);
          const restored = await restoreFrom(session, home, file);
          expect(restored).toContain(first);
          expect(restored).not.toContain(second);

          await session.run(SHELF_A_SERIES(third));
          const beforeReplacing = await listed(home);
          await session.run(started("save_backup_copy", { password: null }));
          await saveOverInPicker(session, home.name, file);

          expect(await answerOf<SavedCopy>(session)).toEqual({
            kind: "saved",
            provider: "Internal storage",
            folder: home.name,
          });
          expect(await listed(home)).toEqual(beforeReplacing);
          expect(await adbFile(`${home.path}/${file}`)).not.toEqual(older);
          expect(await restoreFrom(session, home, file)).toContain(third);
        });
      });
    },
  );

  test(
    "leaves the older backup alone in a folder the app was never given",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf E2E", async (folder) => {
          const session = appSession();
          await addSampleLibraryFromFiles(session, sample);
          const file = await exportedFile(session, folder);
          const older = await adbFile(`${folder.path}/${file}`);

          await session.run(started("save_backup_copy", { password: null }));
          await saveOverInPicker(session, folder.name, file);

          expect(await answerOf<SavedCopy>(session)).toEqual({
            kind: "failed",
            failure: "nameTaken",
          });
          expect(await listed(folder)).toEqual([file]);
          expect(await adbFile(`${folder.path}/${file}`)).toEqual(older);
        });
      });
    },
  );
});

describeOnEmulator(
  "restoring into fresh private Android storage",
  (appSession) => {
    test(
      "restores an exported library into fresh app storage and relinks its books",
      { timeout: TEST_TIMEOUT_MS },
      async () => {
        await withSampleLibraryOnDevice(async (sample) => {
          await withDocumentsFixture("Omnileaf E2E", async (folder) => {
            const session = appSession();
            await addSampleLibraryFromFiles(session, sample);
            const shelf = `Exported shelf ${folder.id}`;
            const series = await session.run(SHELF_A_SERIES(shelf));
            if (typeof series !== "string") {
              throw new Error("the test series did not return an ID");
            }
            const file = await exportedFile(session, folder);
            const original = await adbFile(`${folder.path}/${file}`);

            if (onPhysicalDevice()) {
              throw new Error(
                "only the disposable emulator test package may be reset",
              );
            }
            expect(await adbShell("pm", "clear", ANDROID_TEST_APP_ID)).toBe(
              "Success",
            );
            await restartTestApp(session);

            const status = await call<BackupStatus>(
              session,
              "automatic_backups",
            );
            const folders = await call<FolderPage>(session, "library_folders", {
              after: null,
            });
            const listing = await call<LibraryListing>(
              session,
              "library_listing",
            );
            const before = await call<SeriesPage>(session, "library_series", {
              after: null,
              listing,
            });
            expect(status.destination).toBe("insideApp");
            expect(
              folders.folders.filter(({ kind }) => kind === "linked"),
            ).toEqual([]);
            expect(before.series).toEqual([]);
            expect(await categories(session)).toEqual([]);

            const chosen = await chooseIn(session, folder, file);
            if (chosen.kind !== "preview") {
              throw new Error(
                `expected a preview of the saved backup, got ${chosen.kind}`,
              );
            }
            const restored = await confirmRestore(session, chosen.handle);
            expect(restored.foldersToLink.map(({ name }) => name)).toContain(
              sample.name,
            );
            expect(await categories(session)).toContain(shelf);

            await addSampleLibraryFromFiles(session, sample);
            const labels = await call<SeriesLabels>(session, "series_labels", {
              series: [series],
            });
            expect(
              labels.categories.find(({ category }) => category.name === shelf)
                ?.holding,
            ).toBe(1);
            expect(await adbFile(`${folder.path}/${file}`)).toEqual(original);
          });
        });
      },
    );
  },
);

describeOnEmulator("interrupted Android restore preview", (appSession) => {
  test(
    "keeps the current library after its restore preview is interrupted by a process stop",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf E2E", async (folder) => {
          const session = appSession();
          await addSampleLibraryFromFiles(session, sample);
          const first = `Exported shelf ${folder.id}`;
          const second = `Current shelf ${folder.id}`;
          await session.run(SHELF_A_SERIES(first));
          const file = await exportedFile(session, folder);
          await session.run(SHELF_A_SERIES(second));
          const before = await categories(session);
          const chosen = await chooseIn(session, folder, file);
          if (chosen.kind !== "preview") {
            throw new Error(
              `expected a preview before stopping the test app, got ${chosen.kind}`,
            );
          }

          await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
          await restartTestApp(session);

          expect(
            await call<RestoreOutcome>(session, "restore_backup", {
              handle: chosen.handle,
            }),
          ).toEqual({ kind: "expired" });
          expect(await categories(session)).toEqual(before);
          expect(before).toContain(second);
          const retry = await chooseIn(session, folder, file);
          if (retry.kind !== "preview") {
            throw new Error(
              `expected another preview after restarting, got ${retry.kind}`,
            );
          }
          await confirmRestore(session, retry.handle);
          expect(await categories(session)).not.toContain(second);
        });
      });
    },
  );
});

const RESTORED_NOTICE = "Library restored";
const SHOWS_RESTORED = `return document.body.textContent.includes(${JSON.stringify(RESTORED_NOTICE)});`;
const RESTORE_NOTE = "no_backup/restore-note.json";
const BACKUP_RECORD = "no_backup/automatic-backup-record.json";
/** Shell that reads the record's list of safety copies into `copies` without starting a process, so it keeps up with a restore. */
const READ_COPIES = `read -r record < ${BACKUP_RECORD}; copies=\${record#*beforeRestore}; copies=\${copies%%]*}`;
const WATCHING = "no_backup/watching";
/** Far longer than a restore takes and shorter than adb waits, so a moment that was missed ends the watch. */
const WATCH_ENDS_AFTER_S = 20;
const COMMITTED = `[ -e ${RESTORE_NOTE} ] && [ restored-folders.json -nt ${RESTORE_NOTE} ]`;

/** The files that tell how far a restore has come, in the order it writes them. */
const STOPPED_ONCE = [
  {
    moment: "noted, with no safety copy yet",
    reached: `[ -e ${RESTORE_NOTE} ]`,
    copiesRecorded: 0,
    isRestored: false,
  },
  {
    moment: "its safety copy listed in Recent",
    reached: `${READ_COPIES} && [ "$copies" != "$earlier" ]`,
    copiesRecorded: 1,
    isRestored: false,
  },
  {
    moment: "committed, with nobody told yet",
    reached: COMMITTED,
    copiesRecorded: 1,
    isRestored: true,
  },
] as const;

async function asTheApp(command: string): Promise<string> {
  return adbShell("run-as", ANDROID_TEST_APP_ID, "sh", "-c", `'${command}'`);
}

/** The restore went past the moment it was to be stopped at, which says nothing about the library. */
class MomentMissedError extends Error {
  constructor(moment: string, happened: string, cause?: unknown) {
    super(`The moment was missed: "${moment}". ${happened}`, { cause });
    this.name = "MomentMissedError";
  }
}

/** Freezes the app the moment `reached` holds and only then stops it, since a restore takes less time than a stop does to arrive. */
async function stopTheAppOnce(
  { moment, reached }: { moment: string; reached: string },
  beginRestore: () => Promise<unknown>,
): Promise<void> {
  const pid = await adbShell("pidof", ANDROID_TEST_APP_ID);
  await asTheApp(`rm -f ${WATCHING}`);
  const watched = asTheApp(
    `${READ_COPIES}; earlier=$copies; : > ${WATCHING}; until ${reached}; do [ $SECONDS -lt ${String(WATCH_ENDS_AFTER_S)} ] || exit 0; done; kill -STOP ${pid}; echo stopped`,
  );
  let refusal: unknown;
  const begun = pollUntil(
    async () => ((await isOnPhone(WATCHING)) ? true : undefined),
    ANSWER_TIMEOUT_MS,
    "the shell that watches the restore",
  ).then(() => {
    beginRestore().catch((error: unknown) => {
      refusal = error;
    });
  });
  const [answer] = await Promise.all([watched, begun]);
  await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
  await asTheApp(`rm -f ${WATCHING}`);
  if (answer !== "stopped") {
    throw new MomentMissedError(moment, "The watch ended first.", refusal);
  }
}

const TRIES_AT_A_MOMENT = 5;

/** Tries a moment again after a miss, once the app has told of the restore that went past it. */
async function untilCaught(
  session: Session,
  round: () => Promise<void>,
): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      await round();
      return;
    } catch (error) {
      if (
        !(error instanceof MomentMissedError) ||
        tries === TRIES_AT_A_MOMENT
      ) {
        throw error;
      }
      await reopenTestApp(session);
      await restoreNoteToGo();
      await openLibraryPage(session);
    }
  }
}

async function restoreNoteToGo(): Promise<void> {
  await pollUntil(
    async () => ((await isOnPhone(RESTORE_NOTE)) ? undefined : true),
    ANSWER_TIMEOUT_MS,
    "the note of the restore to go once it is told",
  );
}

async function holdsForTheApp(condition: string): Promise<boolean> {
  return (await asTheApp(`if ${condition}; then echo yes; fi`)) === "yes";
}

async function isOnPhone(file: string): Promise<boolean> {
  return holdsForTheApp(`[ -e ${file} ]`);
}

async function safetyCopiesRecorded(): Promise<number> {
  const record = JSON.parse(await asTheApp(`cat ${BACKUP_RECORD}`)) as {
    beforeRestore: unknown[];
  };
  return record.beforeRestore.length;
}

describeOnEmulator("an Android restore the app is stopped in", (appSession) => {
  test(
    "leaves the library whole, says it was restored only when it was, and keeps no copy that undoes nothing",
    { timeout: STOPPED_ONCE.length * TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf E2E", async (folder) => {
          const session = appSession();
          await addSampleLibraryFromFiles(session, sample);
          await session.run(SHELF_A_SERIES(`Exported shelf ${folder.id}`));
          const file = await exportedFile(session, folder);
          const exported = await categories(session);
          const safetyCopies = async (): Promise<RecentBackup[]> =>
            (await call<RecentBackup[]>(session, "recent_backups")).filter(
              ({ kind }) => kind === "beforeRestoring",
            );
          await call(session, "back_up_now");

          const stopAt = async (
            stop: (typeof STOPPED_ONCE)[number],
          ): Promise<void> => {
            const { moment, copiesRecorded, isRestored } = stop;
            await session.run(SHELF_A_SERIES(`Shelf ${moment}`));
            const before = await categories(session);
            const copiesBefore = await safetyCopies();
            const recordedBefore = await safetyCopiesRecorded();
            const chosen = await chooseIn(session, folder, file);
            if (chosen.kind !== "preview") {
              throw new Error(`expected a preview, got ${chosen.kind}`);
            }

            await stopTheAppOnce(stop, () =>
              session.run(started("restore_backup", { handle: chosen.handle })),
            );
            const recorded = (await safetyCopiesRecorded()) - recordedBefore;
            const isCommitted = await holdsForTheApp(COMMITTED);
            if (recorded !== copiesRecorded || isCommitted !== isRestored) {
              throw new MomentMissedError(
                moment,
                `Safety copies recorded: ${String(recorded)}. Committed: ${String(isCommitted)}.`,
              );
            }
            await reopenTestApp(session);

            const after = await categories(session);
            if (!isRestored && isDeepStrictEqual(after, exported)) {
              throw new MomentMissedError(
                moment,
                "The library was restored before its folders were noted.",
              );
            }
            expect(after, moment).toEqual(isRestored ? exported : before);
            await session.waitFor(
              isRestored
                ? xpath(`//*[normalize-space()='${RESTORED_NOTICE}']`)
                : LIBRARY_HEADING,
              ANSWER_TIMEOUT_MS,
            );
            await restoreNoteToGo();
            expect(await session.run(SHOWS_RESTORED), moment).toBe(isRestored);
            const copies = await safetyCopies();
            if (isRestored) {
              expect(copies, moment).toHaveLength(copiesBefore.length + 1);
            } else {
              expect(copies, moment).toEqual(copiesBefore);
            }
            await openLibraryPage(session);
          };

          for (const stop of STOPPED_ONCE) {
            await untilCaught(session, () => stopAt(stop));
          }
        });
      });
    },
  );
});

describeOnEmulator("replaced Android safety copy", (appSession) => {
  test(
    "confirms the previewed safety copy after its external document is replaced",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf Home Test", async (home) => {
          await withDocumentsFixture("Omnileaf E2E", async (folder) => {
            const session = appSession();
            await addSampleLibraryFromFiles(session, sample);
            await chooseHome(session, home);
            const first = `Before export ${home.id}`;
            const second = `Before restore ${home.id}`;
            await session.run(SHELF_A_SERIES(first));
            const file = await exportedFile(session, folder);
            await session.run(SHELF_A_SERIES(second));
            const beforeRestore = await categories(session);
            const chosen = await chooseIn(session, folder, file);
            if (chosen.kind !== "preview") {
              throw new Error(
                `expected a preview of the exported backup, got ${chosen.kind}`,
              );
            }
            const { safetyCopy } = await confirmRestore(session, chosen.handle);
            if (
              safetyCopy === null ||
              safetyCopy.id.place !== "homeBackups" ||
              !SAFETY_COPY.test(safetyCopy.id.file)
            ) {
              throw new Error(
                "expected a safety copy inside the disposable home folder",
              );
            }
            const recentBefore = await call<RecentBackup[]>(
              session,
              "recent_backups",
            );
            const preview = await call<ChosenBackup>(
              session,
              "choose_recent_backup",
              { id: safetyCopy.id },
            );
            if (preview.kind !== "safetyCopy") {
              throw new Error(
                `expected a preview of the safety copy, got ${preview.kind}`,
              );
            }
            const safetyPath = `${home.path}/Backups/${safetyCopy.id.file}`;
            const replacementPath = `${folder.path}/${file}`;
            const replacement = await adbFile(replacementPath);
            expect(await adbFile(safetyPath)).not.toEqual(replacement);
            await adbShell("cp", `'${replacementPath}'`, `'${safetyPath}'`);
            expect(await adbFile(safetyPath)).toEqual(replacement);

            expect(
              await call<UndoOutcome>(session, "undo_restore", {
                safetyCopy,
              }),
            ).toBe("failed");
            expect(await categories(session)).not.toContain(second);
            expect(
              await call<RestoreOutcome>(session, "restore_backup", {
                handle: preview.handle,
              }),
            ).toEqual({ kind: "undone" });
            expect(await categories(session)).toEqual(beforeRestore);
            const recentAfter = await call<RecentBackup[]>(
              session,
              "recent_backups",
            );
            expect(
              recentAfter.filter(({ kind }) => kind === "beforeRestoring"),
            ).toEqual(
              recentBefore.filter(({ kind }) => kind === "beforeRestoring"),
            );
          });
        });
      });
    },
  );
});

const STORAGE_PROVIDER = "com.android.externalstorage";
const CANCEL_IN_RECENT = xpath(
  "//main//li[@data-backup-at]//button[normalize-space()='Cancel']",
);
const RESTORE_IN_DIALOG = xpath(
  "//*[@role='alertdialog' or @role='dialog']//button[normalize-space()='Restore']",
);
const TRANSFERRED = "ls cache/backup-transfers 2>/dev/null || true";

/** Keeps the app that serves the device's folders from answering, as a cloud app without a connection does, and lets it answer late. */
async function withSilentStorage(
  use: (answerLate: () => Promise<void>) => Promise<void>,
): Promise<void> {
  const pid = await adbShell("pidof", STORAGE_PROVIDER);
  const signal = async (name: "STOP" | "CONT"): Promise<void> => {
    await adbShell("su", "0", "kill", `-${name}`, pid);
  };
  await signal("STOP");
  try {
    await use(() => signal("CONT"));
  } finally {
    await signal("CONT");
  }
}

describeOnEmulator("a backup file slow to arrive", (appSession) => {
  test(
    "is given up at Cancel, leaves no file once it is answered late, and can be chosen again",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf Home Test", async (home) => {
          const session = appSession();
          await addSampleLibraryFromFiles(session, sample);
          await chooseHome(session, home);
          await session.run(SHELF_A_SERIES(`Slow shelf ${home.id}`));
          expect(await call<BackUpNow>(session, "back_up_now")).toEqual({
            kind: "written",
            place: "homeBackups",
          });
          const [newest] = await call<RecentBackup[]>(
            session,
            "recent_backups",
          );
          const row = xpath(
            `//main//li[@data-backup-at="${String(newest?.atMs)}"]//button[@aria-haspopup="dialog"]`,
          );
          const worksUnderWay = async (): Promise<string[]> =>
            (await call<BackupWorkList>(session, "backup_work")).works.map(
              ({ kind }) => kind.kind,
            );
          await openSettingsPage(session, "Backups");

          await withSilentStorage(async (answerLate) => {
            await clickRowOfPage(session, row);
            await session.waitFor(CANCEL_IN_RECENT);
            expect(await worksUnderWay()).toEqual(["gettingFile"]);
            await clickWhenShown(session, CANCEL_IN_RECENT);
            await pollUntil(
              async () =>
                (await session.findWithin(CANCEL_IN_RECENT, 0)) === undefined
                  ? true
                  : undefined,
              ANSWER_TIMEOUT_MS,
              "the fetch to leave the page",
            );
            expect(await worksUnderWay()).toEqual([]);
            await answerLate();
          });

          await pollUntil(
            async () =>
              (await asTheApp(TRANSFERRED)) === "" ? true : undefined,
            ANSWER_TIMEOUT_MS,
            "the cancelled file to go",
          );
          await clickRowOfPage(session, row);
          await session.waitFor(RESTORE_IN_DIALOG, ANSWER_TIMEOUT_MS);
          expect(await worksUnderWay()).toEqual([]);
        });
      });
    },
  );
});

function stepTitled(title: string): Locator {
  return xpath(`//h1[normalize-space()="${title}"]`);
}

function buttonStarting(name: string): Locator {
  return xpath(`//main//button[starts-with(normalize-space(), "${name}")]`);
}

const NEWER_FOLDER = "omnileaf-2099-01-02-0900.omnileaf-backup";
const NEWER_FILE = "omnileaf-2099-01-01-0900.omnileaf-backup";

const TYPE_THE_PASSWORD = `return (() => {
  const field = document.querySelector("[role=dialog] input");
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  ).set;
  setValue.call(field, ${JSON.stringify(PASSWORD)});
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
})();`;

/** Exports a library with a shelf, then leaves the test app as a new install that has never been opened. */
async function exportThenReinstall(
  session: Session,
  sample: Parameters<typeof addSampleLibraryFromFiles>[1],
  folder: DocumentsFixture,
  beforeReinstalling: () => Promise<void> = () => Promise.resolve(),
): Promise<{ readonly file: string; readonly shelves: readonly string[] }> {
  await addSampleLibraryFromFiles(session, sample);
  await session.run(SHELF_A_SERIES(`Exported shelf ${folder.id}`));
  const shelves = await categories(session);
  const file = await exportedFile(session, folder);
  await beforeReinstalling();
  if (onPhysicalDevice()) {
    throw new Error("only the disposable emulator test package may be reset");
  }
  expect(await adbShell("pm", "clear", ANDROID_TEST_APP_ID)).toBe("Success");
  await reopenTestApp(session);
  await session.waitFor(stepTitled("Welcome to Omnileaf"), ANSWER_TIMEOUT_MS);
  return { file, shelves };
}

async function finishFromTheFoldersStep(
  session: Session,
  folder: string,
): Promise<void> {
  await session.waitFor(stepTitled("Already have comics or books?"));
  await session.waitFor(xpath(`//button[@aria-label="Link ${folder}"]`));
  await clickWhenShown(session, buttonStarting("Skip, "));
  await clickWhenShown(session, buttonStarting("Open my library"));
  await openLibraryPage(session);
}

describeOnEmulator("bringing a library back at first launch", (appSession) => {
  test(
    "restores a backup file from Welcome back, stays restored when the app is closed there, and opens the library",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf E2E", async (folder) => {
          const session = appSession();
          const { file, shelves } = await exportThenReinstall(
            session,
            sample,
            folder,
          );

          await clickWhenShown(
            session,
            buttonStarting("I’ve used Omnileaf before"),
          );
          await clickWhenShown(
            session,
            buttonStarting("Restore a backup file"),
          );
          await openInPicker(session, folder.name, file);
          await session.waitFor(stepTitled("Your backup"), ANSWER_TIMEOUT_MS);
          await clickWhenShown(session, buttonStarting("Restore"));
          await session.waitFor(
            stepTitled("Where Omnileaf saves your data"),
            ANSWER_TIMEOUT_MS,
          );
          expect(await categories(session)).toEqual(shelves);
          expect(await call<RecentBackup[]>(session, "recent_backups")).toEqual(
            [],
          );

          await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
          await reopenTestApp(session);
          await session.waitFor(
            stepTitled("Where Omnileaf saves your data"),
            ANSWER_TIMEOUT_MS,
          );
          await clickWhenShown(session, buttonStarting("Continue"));
          await finishFromTheFoldersStep(session, sample.name);

          expect(await categories(session)).toEqual(shelves);
        });
      });
    },
  );

  test(
    "finds the backups an earlier install left in the chosen home folder and restores the newest that is one",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf Home Test", async (home) => {
          await withDocumentsFixture("Omnileaf E2E", async (folder) => {
            const session = appSession();
            const { file, shelves } = await exportThenReinstall(
              session,
              sample,
              folder,
            );
            const backups = `${home.path}/Backups`;
            await adbShell("mkdir", "-p", `'${backups}'`);
            await adbShell(
              "cp",
              `'${folder.path}/${file}'`,
              `'${backups}/${file}'`,
            );
            await adbShell("mkdir", `'${backups}/${NEWER_FOLDER}'`);
            await adbShell(
              "echo",
              "nothing",
              ">",
              `'${backups}/${NEWER_FILE}'`,
            );
            const left = await adbFile(`${backups}/${file}`);

            await clickWhenShown(session, buttonStarting("Get started"));
            await clickWhenShown(
              session,
              xpath("//main//button[@aria-labelledby][@aria-describedby]"),
            );
            await pickHomeFolder(session, home.name);
            await session.waitFor(
              stepTitled("Backups are here"),
              ANSWER_TIMEOUT_MS,
            );
            await clickWhenShown(session, buttonStarting("Restore the newest"));
            await finishFromTheFoldersStep(session, sample.name);

            expect(await categories(session)).toEqual(shelves);
            expect(await listed(home)).toEqual(["Backups"]);
            expect(await adbFile(`${backups}/${file}`)).toEqual(left);
          });
        });
      });
    },
  );

  test(
    "passes over a backup in the home folder its password shows damaged and restores the one before it",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withSampleLibraryOnDevice(async (sample) => {
        await withDocumentsFixture("Omnileaf Home Test", async (home) => {
          await withDocumentsFixture("Omnileaf E2E", async (folder) => {
            const session = appSession();
            const backups = `${home.path}/Backups`;
            const damaged = `${backups}/${NEWER_FILE}`;
            const { file, shelves } = await exportThenReinstall(
              session,
              sample,
              folder,
              async () => {
                const saved = await saveCopyInto(session, home, PASSWORD);
                expect(saved.kind).toBe("saved");
                const [sealed = ""] = await listed(home);
                await adbShell("mkdir", "-p", `'${backups}'`);
                await adbShell(
                  "mv",
                  `'${home.path}/${sealed}'`,
                  `'${damaged}'`,
                );
                await adbShell("echo", "damage", ">>", `'${damaged}'`);
              },
            );
            await adbShell(
              "cp",
              `'${folder.path}/${file}'`,
              `'${backups}/${file}'`,
            );
            const left = await adbFile(damaged);

            await clickWhenShown(session, buttonStarting("Get started"));
            await clickWhenShown(
              session,
              xpath("//main//button[@aria-labelledby][@aria-describedby]"),
            );
            await pickHomeFolder(session, home.name);
            await session.waitFor(
              stepTitled("Backups are here"),
              ANSWER_TIMEOUT_MS,
            );
            await clickWhenShown(session, buttonStarting("Restore the newest"));
            await session.waitFor(
              xpath("//*[@role='dialog']//input"),
              ANSWER_TIMEOUT_MS,
            );
            await session.run(TYPE_THE_PASSWORD);
            await clickWhenShown(
              session,
              xpath("//*[@role='dialog']//button[normalize-space()='Open']"),
            );
            await session.waitFor(
              xpath("//*[contains(text(), 'Newer backups couldn’t be read.')]"),
              ANSWER_TIMEOUT_MS,
            );
            await finishFromTheFoldersStep(session, sample.name);

            expect(await categories(session)).toEqual(shelves);
            expect(await adbFile(damaged)).toEqual(left);
          });
        });
      });
    },
  );
});
