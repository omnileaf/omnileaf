import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, expect, test } from "vitest";

import type {
  BackUpNow,
  ChosenBackup,
  OpenedBackup,
  RecentBackup,
  RestoreOutcome,
  SavedCopy,
  UndoOutcome,
} from "../../src/lib/ipc/bindings.ts";
import { ANDROID_TEST_APP_ID, adbFile, adbShell } from "./android-settings.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openSettingsPage,
} from "./app-session.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  backOutOfThePicker,
  openInPicker,
  saveInPicker,
} from "./documents-picker.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const ADB_TIMEOUT_MS = 30_000;
const ANSWER_TIMEOUT_MS = 60_000;
const PASSWORD = "sample password";
const FIRST_SHELF = "Backup shelf 01";
const SECOND_SHELF = "Backup shelf 02";
const NOT_A_BACKUP = "Not a backup.omnileaf-backup";
const BACKUP_START = Buffer.from("OMNILEAF-BACKUP\u0000\u0002", "latin1");
const SAVED_COPY =
  /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;
const APP_FILES_WRITTEN =
  "rm -f backups/omnileaf-* automatic-backup-record.json restored-folders.json";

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
  return true;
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
