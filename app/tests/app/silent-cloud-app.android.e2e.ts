import { afterAll, afterEach, beforeAll, expect, test } from "vitest";

import type {
  BackUpNow,
  BackupPlace,
  BackupStatus,
  ChosenBackup,
  RecentBackup,
} from "../../src/lib/ipc/bindings.ts";
import {
  clickRowOfPage,
  describeOnEmulator,
  openSettingsPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import {
  CLOUD,
  filesIn,
  OTHER_CLOUD,
  pickCloud,
  putInMood,
  renameIn,
  showTheClouds,
  type TestCloud,
} from "./test-cloud.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 6 * 60_000;
/** A cloud app that says nothing is given up on after a minute, for each thing it is asked. */
const GIVEN_UP_TIMEOUT_MS = 3 * 60_000;
const ANSWER_TIMEOUT_MS = 60_000;
const FOLDER_ROW = xpath("//main//button[.//*[normalize-space()='Folder']]");
const BACKUP = /^omnileaf-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.omnileaf-backup$/u;

/** Starts a command and waits for its answer apart, since a script may not wait as long as a silent cloud app takes. */
async function call<T>(
  session: Session,
  command: string,
  args: object = {},
): Promise<T> {
  await session.run(
    `window.testAnswer = undefined;
     window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(
       (answer) => { window.testAnswer = JSON.stringify({ answer }); },
       (error) => { window.testAnswer = JSON.stringify({ error }); },
     );
     return true;`,
  );
  await session.waitUntil(
    "return window.testAnswer !== undefined;",
    `${command} to answer`,
    GIVEN_UP_TIMEOUT_MS,
  );
  const told = JSON.parse(
    String(await session.run("return window.testAnswer;")),
  ) as { readonly answer: T; readonly error?: unknown };
  if (told.error !== undefined) {
    throw new Error(`${command} failed: ${JSON.stringify(told.error)}`);
  }
  return told.answer;
}

interface Listing {
  readonly sort: { readonly direction: string };
}

/** Turns the library's sort direction over, a change a backup holds. */
async function changeTheLibrary(session: Session): Promise<void> {
  const listing = await call<Listing>(session, "library_listing");
  const direction =
    listing.sort.direction === "ascending" ? "descending" : "ascending";
  await call(session, "set_library_listing", {
    listing: { ...listing, sort: { ...listing.sort, direction } },
  });
}

interface Taken {
  readonly place: BackupPlace;
  readonly tookMs: number;
}

/** Takes a backup of a library that has changed since the last one. */
async function backUp(session: Session): Promise<Taken> {
  await changeTheLibrary(session);
  const beganAtMs = Date.now();
  const made = await call<BackUpNow>(session, "back_up_now");
  if (made.kind !== "written") {
    throw new Error(`no backup was written: ${JSON.stringify(made)}`);
  }
  return { place: made.place, tookMs: Date.now() - beganAtMs };
}

/** A cloud app that answers again is only asked for more once it has answered what it was asked before. */
async function backUpOnceItAnswers(session: Session): Promise<void> {
  await pollUntil(
    async () =>
      (await backUp(session)).place === "chosenFolder" ? true : undefined,
    ANSWER_TIMEOUT_MS,
    "a backup in the cloud app",
  );
}

async function chooseOnThePage(
  session: Session,
  cloud: TestCloud,
): Promise<void> {
  await openSettingsPage(session, "Backups");
  await clickRowOfPage(session, FOLDER_ROW);
  await pickCloud(session, cloud);
  await pollUntil(
    async () => {
      const status = await call<BackupStatus>(session, "automatic_backups");
      return status.chosenFolder?.endsWith(`› ${cloud.name}`) === true
        ? true
        : undefined;
    },
    ANSWER_TIMEOUT_MS,
    `${cloud.name} to be the folder for backups`,
  );
}

function newestBackup(session: Session): Promise<RecentBackup | undefined> {
  return call<RecentBackup[]>(session, "recent_backups").then(
    (recent) => recent[0],
  );
}

describeOnEmulator("backups in a cloud app that fails", (appSession) => {
  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await showTheClouds(true);
    await chooseOnThePage(appSession(), CLOUD);
    await backUpOnceItAnswers(appSession());
  }, TEST_TIMEOUT_MS);

  afterEach(async () => {
    await putInMood(CLOUD, "ANSWERS");
    await putInMood(OTHER_CLOUD, "ANSWERS");
  });

  afterAll(async () => {
    await showTheClouds(false);
  });

  test.for(["CANNOT_SYNC", "CHANGES_BYTES"] as const)(
    "a cloud app that %s gets no backup, and the app keeps it",
    { timeout: TEST_TIMEOUT_MS },
    async (mood) => {
      const session = appSession();
      const held = await filesIn(CLOUD);
      await putInMood(CLOUD, mood);

      const { place } = await backUp(session);

      expect(place).toBe("insideApp");
      expect((await newestBackup(session))?.id.place).toBe("insideApp");
      expect(await filesIn(CLOUD)).toEqual(held);
    },
  );

  test(
    "a backup that lost its name stays when another file takes that name as it gets it back",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await backUpOnceItAnswers(session);
      const file = (await newestBackup(session))?.id.file ?? "";
      await renameIn(CLOUD, file, `${file}.partial`);
      await putInMood(CLOUD, "TAKES_NAMES");

      const { place } = await backUp(session);

      const held = await filesIn(CLOUD);
      expect(place).toBe("insideApp");
      expect(held).toContain(file);
      expect(held.filter((name) => name.includes(".partial"))).toEqual([
        `${file}.partial`,
      ]);
      expect(held.filter((name) => name.includes("(1)"))).toEqual([]);
    },
  );

  test(
    "a silent cloud app is given up on, and another one still takes backups",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await putInMood(CLOUD, "SILENT");

      const first = await backUp(session);
      const second = await backUp(session);
      const kept = await newestBackup(session);
      await chooseOnThePage(session, OTHER_CLOUD);
      const elsewhere = await backUp(session);

      expect([first.place, second.place, kept?.id.place]).toEqual([
        "insideApp",
        "insideApp",
        "insideApp",
      ]);
      expect(second.tookMs).toBeLessThan(first.tookMs / 2);
      expect(elsewhere.place).toBe("chosenFolder");
      const stored = await filesIn(OTHER_CLOUD);
      expect(stored).not.toEqual([]);
      expect(stored.filter((name) => !BACKUP.test(name))).toEqual([]);
    },
  );

  test(
    "a restore from a cloud app that falls silent is given up on, and works once it answers",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await backUpOnceItAnswers(session);
      const newest = await newestBackup(session);
      await putInMood(OTHER_CLOUD, "SILENT");

      const silent = await call<ChosenBackup>(session, "choose_recent_backup", {
        id: newest?.id,
      });
      await putInMood(OTHER_CLOUD, "ANSWERS");
      await backUpOnceItAnswers(session);
      const answered = await call<ChosenBackup>(
        session,
        "choose_recent_backup",
        { id: newest?.id },
      );

      expect(newest?.id.place).toBe("chosenFolder");
      expect(silent.kind).toBe("refused");
      expect(answered.kind).toBe("preview");
    },
  );
});
