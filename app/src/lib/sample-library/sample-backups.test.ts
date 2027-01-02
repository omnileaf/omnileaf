import { expect, test } from "vitest";

import { BACKUP_STATES, SAMPLE_BACKUP_PASSWORD } from "./sample-backups.ts";
import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import { sampleBookId } from "./sample-library.ts";

function backendFor(search = "") {
  return sampleBackend(scenarioFrom(new URLSearchParams(search)), {
    emit: () => undefined,
  });
}

test("loads every state of backups with a status and a Recent list", async () => {
  for (const state of BACKUP_STATES) {
    const backend = backendFor(`backups=${state}`);

    const status = await backend.automaticBackups();
    const recent = await backend.recentBackups();

    expect(status.settings.on).toBe(state !== "off");
    expect(status.late).toBe(state === "late" || state === "failing");
    expect(recent.length > 0).toBe(state !== "none");
  }
});

test("tells where backups go when the folder can't be reached or can't hold them", async () => {
  const unreachable = await backendFor(
    "backups=unreachable",
  ).automaticBackups();
  const refused = await backendFor("backups=refused").automaticBackups();
  const inside = await backendFor("backups=inside").automaticBackups();

  expect(unreachable.folderProblem?.kind).toBe("unreachable");
  expect(refused.folderProblem?.kind).toBe("cannotHoldBackups");
  expect(inside.lastBackup?.place).toBe("insideApp");
  expect(inside.folderProblem).toBeNull();
});

test("tells no count of history left out or of what a backup holds under Screenshot mode", async () => {
  const backend = backendFor("backups=trimmed");
  const told = await backend.automaticBackups();
  const chosen = await backend.chooseBackup();
  await backend.setScreenshotMode(true);

  const withheld = await backend.automaticBackups();
  const hidden = await backend.chooseBackup();

  expect(told.historyLeftOut?.sessions).toBeGreaterThan(0);
  expect(withheld.historyLeftOut?.sessions).toBeNull();
  expect(withheld.historyLeftOut?.keptFromMs).not.toBeNull();
  expect(told.coversLeftOut?.series).toBeGreaterThan(0);
  expect(withheld.coversLeftOut).toEqual({ series: null });
  expect(chosen.kind === "preview" && chosen.preview.holds).toBeTruthy();
  expect(hidden.kind === "preview" && hidden.preview.holds).toBeNull();
});

test("restores the chosen backup once, keeping a safety copy Recent lists and Undo uses", async () => {
  const backend = backendFor("backups=recent");
  const chosen = await backend.chooseBackup();
  if (chosen.kind !== "preview") {
    throw new Error("the sample should preview a backup");
  }

  const restored = await backend.restoreBackup(chosen.handle);
  const again = await backend.restoreBackup(chosen.handle);
  const recent = await backend.recentBackups();
  const folders = await backend.foldersToLink();
  await backend.putOffLinkingFolders();
  const putOff = await backend.foldersToLink();

  expect(restored.kind).toBe("restored");
  expect(again.kind).toBe("expired");
  expect(recent[0]?.kind).toBe("beforeRestoring");
  expect(restored.kind === "restored" && restored.safetyCopy?.id).toEqual(
    recent[0]?.id,
  );
  expect(folders).toEqual({
    restored: true,
    folders: [
      { name: "Comics", place: "Internal storage" },
      { name: "Manga", place: "SD card" },
    ],
    putOff: false,
  });
  expect(putOff.putOff).toBe(true);
  if (restored.kind !== "restored" || restored.safetyCopy === null) {
    throw new Error("the restored sample must offer Undo");
  }
  expect(await backend.undoRestore(restored.safetyCopy)).toBe("undone");
  expect((await backend.foldersToLink()).folders).toEqual([]);
});

test("keeps no safety copy of the empty library a first launch restores over", async () => {
  const backend = backendFor("launch=first");
  const before = await backend.foldersToLink();

  const restored = await backend.restoreBackup(await previewedHandle(backend));
  const after = await backend.foldersToLink();

  expect(before.restored).toBe(false);
  expect(restored.kind === "restored" && restored.safetyCopy).toBeNull();
  expect(await backend.recentBackups()).toEqual([]);
  expect(after.restored).toBe(true);
});

test("finds a backup an earlier install left in the home folder only when asked to", async () => {
  const left = backendFor("launch=first&home=backups");
  const nothing = backendFor("launch=first");

  expect(await left.homeBackupMadeOn()).toBe("2026-10-12");
  const chosen = await left.chooseHomeBackup([]);
  expect([chosen.madeOn, chosen.chosen.kind]).toEqual([
    "2026-10-12",
    "preview",
  ]);
  expect(await nothing.homeBackupMadeOn()).toBeNull();
  const none = {
    file: null,
    madeOn: null,
    skippedNewer: false,
    chosen: { kind: "refused", refusal: "unreadable" },
  };
  expect(await nothing.chooseHomeBackup([])).toEqual(none);
  expect(await left.chooseHomeBackup([chosen.file ?? ""])).toEqual(none);
});

const BOOKMARKED_BOOK = sampleBookId(4, 1);
const BOOKMARKED_PAGE = 2;

async function bookmarkReceipt(backend: ReturnType<typeof backendFor>) {
  const added = await backend.addBookmarksUndoable([
    { book: BOOKMARKED_BOOK, pages: [BOOKMARKED_PAGE] },
  ]);
  if (added.undo === null) {
    throw new Error("the new bookmark should have an Undo receipt");
  }
  return added.undo;
}

async function previewedHandle(backend: ReturnType<typeof backendFor>) {
  const chosen = await backend.chooseBackup();
  if (chosen.kind !== "preview") {
    throw new Error("the sample should preview a backup");
  }
  return chosen.handle;
}

test("expires bookmark receipts when Restore replaces the library", async () => {
  const backend = backendFor("backups=recent");
  const receipt = await bookmarkReceipt(backend);

  const restored = await backend.restoreBackup(await previewedHandle(backend));

  expect(restored.kind).toBe("restored");
  expect(await backend.undoBookmarkAddition(receipt)).toEqual({ removed: [] });
  expect(
    (await backend.openBook(BOOKMARKED_BOOK, [])).bookmarkedPages,
  ).toContain(BOOKMARKED_PAGE);
});

test("expires bookmark receipts created after Restore when Undo Restore succeeds", async () => {
  const backend = backendFor("backups=recent");
  const restored = await backend.restoreBackup(await previewedHandle(backend));
  if (restored.kind !== "restored" || restored.safetyCopy === null) {
    throw new Error("the sample should return a safety copy");
  }
  const receipt = await bookmarkReceipt(backend);

  expect(await backend.undoRestore(restored.safetyCopy)).toBe("undone");
  expect(await backend.undoBookmarkAddition(receipt)).toEqual({ removed: [] });
  expect(
    (await backend.openBook(BOOKMARKED_BOOK, [])).bookmarkedPages,
  ).toContain(BOOKMARKED_PAGE);
});

test.each([
  ["fails", "failed"],
  ["bookopen", "bookOpen"],
  ["notkept", "safetyCopyNotKept"],
] as const)(
  "keeps bookmark receipts when Restore %s",
  async (scenario, kind) => {
    const backend = backendFor(`restore=${scenario}`);
    const receipt = await bookmarkReceipt(backend);

    expect(
      (await backend.restoreBackup(await previewedHandle(backend))).kind,
    ).toBe(kind);
    expect(await backend.undoBookmarkAddition(receipt)).toEqual({
      removed: [{ book: BOOKMARKED_BOOK, pages: [BOOKMARKED_PAGE] }],
    });
  },
);

test("keeps bookmark receipts when the chosen restore is cancelled", async () => {
  const backend = backendFor();
  const receipt = await bookmarkReceipt(backend);
  const handle = await previewedHandle(backend);

  await backend.discardChosenBackup(handle);

  expect((await backend.restoreBackup(handle)).kind).toBe("expired");
  expect(await backend.undoBookmarkAddition(receipt)).toEqual({
    removed: [{ book: BOOKMARKED_BOOK, pages: [BOOKMARKED_PAGE] }],
  });
});

test.each([
  ["fails", "failed"],
  ["bookopen", "bookOpen"],
] as const)(
  "keeps bookmark receipts when Undo Restore %s",
  async (scenario, kind) => {
    const backend = backendFor(`undo=${scenario}`);
    const restored = await backend.restoreBackup(
      await previewedHandle(backend),
    );
    if (restored.kind !== "restored" || restored.safetyCopy === null) {
      throw new Error("the sample should return a safety copy");
    }
    const receipt = await bookmarkReceipt(backend);

    expect(await backend.undoRestore(restored.safetyCopy)).toBe(kind);
    expect(await backend.undoBookmarkAddition(receipt)).toEqual({
      removed: [{ book: BOOKMARKED_BOOK, pages: [BOOKMARKED_PAGE] }],
    });
  },
);

test("asks for the password of a sealed backup and tells each wrong one apart", async () => {
  const backend = backendFor("restore=password");
  const chosen = await backend.chooseBackup();
  if (chosen.kind !== "needsPassword") {
    throw new Error("the sample should ask for a password");
  }

  const refused = await backend.restoreBackup(chosen.handle);
  const empty = await backend.openSealedBackup(chosen.handle, "");
  const wrong = await backend.openSealedBackup(chosen.handle, "another");
  const opened = await backend.openSealedBackup(
    chosen.handle,
    SAMPLE_BACKUP_PASSWORD,
  );

  expect(refused.kind).toBe("expired");
  expect(empty.kind).toBe("passwordEmpty");
  expect(wrong.kind).toBe("wrongPassword");
  expect(opened.kind).toBe("preview");
  expect((await backend.restoreBackup(chosen.handle)).kind).toBe("restored");
});

test("refuses a backup from a newer app or a damaged one, and fails a restore or an Undo when asked", async () => {
  const newer = await backendFor("restore=newer").chooseBackup();
  const damaged = await backendFor("restore=damaged").chooseBackup();
  const failing = backendFor("restore=fails");
  const chosen = await failing.chooseBackup();
  const undoFails = backendFor("undo=fails");

  expect(newer).toEqual({ kind: "refused", refusal: "fromNewerApp" });
  expect(damaged).toEqual({ kind: "refused", refusal: "damaged" });
  expect(
    chosen.kind === "preview" && (await failing.restoreBackup(chosen.handle)),
  ).toEqual({ kind: "failed" });
  const toUndo = await undoFails.chooseBackup();
  if (toUndo.kind !== "preview") {
    throw new Error("the sample must preview a backup");
  }
  const restored = await undoFails.restoreBackup(toUndo.handle);
  if (restored.kind !== "restored" || restored.safetyCopy === null) {
    throw new Error("the restored sample must offer Undo");
  }
  expect(await undoFails.undoRestore(restored.safetyCopy)).toBe("failed");
});

test("backs up now into the folder backups go to and saves a copy", async () => {
  expect(await backendFor().backUpNow()).toEqual({
    kind: "written",
    place: "homeBackups",
  });
  expect(await backendFor("backups=unreachable").backUpNow()).toEqual({
    kind: "written",
    place: "insideApp",
  });
  expect(await backendFor().saveBackupCopy(null)).toEqual({
    kind: "saved",
    provider: "Drive",
    folder: "Backups",
  });
  expect(await backendFor().saveBackupCopy("")).toEqual({
    kind: "failed",
    failure: "passwordEmpty",
  });
});

test("fails Back up now and Save a copy, or cancels the copy, when asked", async () => {
  expect(await backendFor("backupnow=fails").backUpNow()).toEqual({
    kind: "failed",
    failure: "unwritable",
  });
  expect(await backendFor("backupnow=stopped").backUpNow()).toEqual({
    kind: "stopped",
  });
  expect(await backendFor("backupnow=full").backUpNow()).toEqual({
    kind: "failed",
    failure: "outOfSpace",
  });
  expect(await backendFor("copy=cancelled").saveBackupCopy(null)).toEqual({
    kind: "cancelled",
  });
  expect(await backendFor("copy=fails").saveBackupCopy("sample")).toEqual({
    kind: "failed",
    failure: "unwritable",
  });
});

test("refuses a file that is not a backup", async () => {
  expect(await backendFor("restore=notbackup").chooseBackup()).toEqual({
    kind: "refused",
    refusal: "notABackup",
  });
});

test("keeps the chosen backup for another try while a book is open or the safety copy is not kept", async () => {
  for (const [scenario, kind] of [
    ["bookopen", "bookOpen"],
    ["notkept", "safetyCopyNotKept"],
  ] as const) {
    const backend = backendFor(`restore=${scenario}`);
    const chosen = await backend.chooseBackup();
    if (chosen.kind !== "preview") {
      throw new Error("the sample should preview a backup");
    }

    const first = await backend.restoreBackup(chosen.handle);
    const again = await backend.restoreBackup(chosen.handle);

    expect(first.kind).toBe(kind);
    expect(again.kind).toBe(kind);
  }
});

test("tells a restore whose safety copy left history out, with no count under Screenshot mode", async () => {
  const backend = backendFor("restore=trimmed");
  const told = await backend.chooseBackup();
  const restored =
    told.kind === "preview" ? await backend.restoreBackup(told.handle) : null;
  await backend.setScreenshotMode(true);
  const hidden = await backend.chooseBackup();
  const withheld =
    hidden.kind === "preview"
      ? await backend.restoreBackup(hidden.handle)
      : null;

  expect(
    restored?.kind === "restored" && restored.historyLeftOut?.sessions,
  ).toBeGreaterThan(0);
  expect(
    withheld?.kind === "restored" && withheld.historyLeftOut,
  ).toMatchObject({ sessions: null });
  expect(restored).toMatchObject({ coversLeftOut: { series: 12 } });
  expect(withheld).toMatchObject({ coversLeftOut: { series: null } });
});

test("says Undo can't run while a book is open", async () => {
  const backend = backendFor("undo=bookopen");
  const chosen = await backend.chooseBackup();
  if (chosen.kind !== "preview") {
    throw new Error("the sample must preview a backup");
  }
  const restored = await backend.restoreBackup(chosen.handle);
  if (restored.kind !== "restored" || restored.safetyCopy === null) {
    throw new Error("the restored sample must offer Undo");
  }

  expect(await backend.undoRestore(restored.safetyCopy)).toBe("bookOpen");
});

test("ignores an unknown backups, restore or undo scenario", () => {
  const scenario = scenarioFrom(
    new URLSearchParams(
      "backups=sideways&restore=sideways&undo=sideways&backupnow=sideways&copy=sideways",
    ),
  );

  expect([
    scenario.backups,
    scenario.restore,
    scenario.undo,
    scenario.backUpNow,
    scenario.copy,
  ]).toEqual(["none", "succeeds", "succeeds", "written", "saved"]);
});

test("drops each folder a restore named once a folder is added, as linking it does", async () => {
  const backend = backendFor();
  const chosen = await backend.chooseBackup();
  if (chosen.kind === "preview") {
    await backend.restoreBackup(chosen.handle);
  }

  await backend.addLibraryFolder("untilForgotten", null);

  expect((await backend.foldersToLink()).folders).toEqual([
    { name: "Manga", place: "SD card" },
  ]);
});

test("backs up at once into the folder chosen for backups, listing only what it holds", async () => {
  const backend = backendFor("backups=unreachable");

  const picked = await backend.chooseBackupsFolder();
  const chosen = await backend.automaticBackups();
  const first = await backend.recentBackups();
  const written = await backend.backUpNow();
  const after = await backend.recentBackups();

  expect(picked).toBe("chosen");
  expect(chosen).toMatchObject({
    destination: "chosenFolder",
    chosenFolder: "Internal storage › Documents › Backups",
    folderProblem: null,
    stoppedSinceMs: null,
  });
  expect(chosen.lastBackup).toMatchObject({
    place: "chosenFolder",
    location: chosen.chosenFolder,
  });
  expect(first.map(({ id }) => id.place)).toEqual(["chosenFolder"]);
  expect(written).toEqual({ kind: "written", place: "chosenFolder" });
  expect(after.map(({ id }) => id.place)).toEqual([
    "chosenFolder",
    "chosenFolder",
  ]);
});

test("leaves backups where they go when no folder is chosen or it can only be read", async () => {
  const left = backendFor("backups=recent&backupsfolder=cancelled");
  const readOnly = backendFor("backups=recent&backupsfolder=readonly");

  expect(await left.chooseBackupsFolder()).toBe("cancelled");
  expect(await readOnly.chooseBackupsFolder()).toBe("readOnly");
  for (const backend of [left, readOnly]) {
    expect((await backend.automaticBackups()).chosenFolder).toBeNull();
    expect((await backend.backupWork()).works).toEqual([]);
  }
});

test("names the folder chosen for backups while it takes them and once it cannot be reached", async () => {
  const taken = await backendFor("backups=chosen").automaticBackups();
  const lost = await backendFor("backups=chosenlost").automaticBackups();

  expect(taken.lastBackup?.place).toBe("chosenFolder");
  expect(taken.folderProblem).toBeNull();
  expect(lost.lastBackup?.place).toBe("insideApp");
  expect(lost.folderProblem?.kind).toBe("unreachable");
  expect(lost.chosenFolder).toBe(taken.chosenFolder);
});

test("lists the backups the designs name under their own content", async () => {
  const backend = backendFor("content=designs-backups&backups=recent");

  const recent = await backend.recentBackups();
  const status = await backend.automaticBackups();

  expect(recent.map(({ device }) => device)).toEqual(
    Array.from({ length: 7 }, () => "Galaxy S24"),
  );
  expect(recent.map(({ atMs }) => new Date(atMs).toISOString())).toEqual([
    "2026-12-20T14:02:00.000Z",
    "2026-12-19T14:05:00.000Z",
    "2026-12-18T14:01:00.000Z",
    "2026-12-17T14:03:00.000Z",
    "2026-12-16T14:00:00.000Z",
    "2026-12-15T14:02:00.000Z",
    "2026-12-14T14:04:00.000Z",
  ]);
  expect(status.lastBackup?.atMs).toBe(recent[0]?.atMs);
});

test("a full phone keeps yesterday's backup and says why the last run failed", async () => {
  const backend = backendFor("content=designs-backups&backups=full");

  const status = await backend.automaticBackups();
  const recent = await backend.recentBackups();

  expect(status.failure?.kind).toBe("outOfSpace");
  expect(status.lastBackup?.atMs).toBe(recent[0]?.atMs);
  expect(recent).toHaveLength(7);
});

test.each([
  ["getting", "gettingFile", { bytes: 22_020_096, listedBytes: 52_428_800 }],
  ["unsized", "gettingFile", null],
  ["checking", "checking", null],
])("work standing at %s never ends", async (stand, stage, fetched) => {
  const backend = backendFor(`backups=recent&backupwork=${stand}`);
  let hasAnswered = false;

  void Promise.resolve(backend.chooseBackup()).then(() => {
    hasAnswered = true;
  });
  await Promise.resolve();
  const { works } = await backend.backupWork();

  expect(works).toMatchObject([{ stage, fetched, outcome: null }]);
  expect(hasAnswered).toBe(false);
});

test("previews a copy kept before a restore with the time it was made", async () => {
  const backend = backendFor("content=designs-backups&backups=recent");
  await backend.restoreBackup(await previewedHandle(backend));
  const [kept] = await backend.recentBackups();
  if (kept === undefined) {
    throw new Error("the restore kept no copy");
  }

  const chosen = await backend.chooseRecentBackup(kept.id);

  expect(kept.kind).toBe("beforeRestoring");
  expect(chosen).toMatchObject({
    kind: "safetyCopy",
    preview: { madeAtMs: kept.atMs },
  });
});

test("work that has only begun never counts as running long", async () => {
  const backend = backendFor("backups=recent&backupwork=begun");
  const handle = await previewedHandle(backend);

  void Promise.resolve(backend.backUpNow());
  void Promise.resolve(backend.restoreBackup(handle));
  await Promise.resolve();
  const { works } = await backend.backupWork();

  expect(
    works
      .filter(({ outcome }) => outcome === null)
      .map(({ kind, stage }) => [kind.kind, stage]),
  ).toEqual([
    ["backingUp", "picking"],
    ["restoring", "picking"],
  ]);
});

test("tells of a restore and of an Undo the app was closed in", async () => {
  const kindsOf = async (stand: string) => {
    const { works } = await backendFor(`backupwork=${stand}`).backupWork();
    return works.map(({ kind, outcome }) => [kind.kind, outcome?.kind]);
  };

  expect(await kindsOf("restorecut")).toEqual([["restoring", "notFinished"]]);
  expect(await kindsOf("undocut")).toEqual([["undoing", "notFinished"]]);
});

test("the designs' restore names folders to link only where no backup was made yet", async () => {
  const foldersAfter = async (search: string): Promise<string[]> => {
    const backend = backendFor(`content=designs-backups&${search}`);
    await backend.restoreBackup(await previewedHandle(backend));
    const { folders } = await backend.foldersToLink();
    return folders.map(({ name }) => name);
  };

  expect(await foldersAfter("backups=recent")).toEqual([]);
  expect(await foldersAfter("backups=none")).toEqual(["Comics", "Manga"]);
});

test("the designs' backups withhold their counts while 18+ series are hidden", async () => {
  const chosen = await backendFor(
    "content=designs-backups-hidden&backups=recent",
  ).chooseBackup();

  expect(chosen).toMatchObject({ preview: { holds: null } });
});
