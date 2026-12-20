import { expect, test } from "vitest";

import { BACKUP_STATES, SAMPLE_BACKUP_PASSWORD } from "./sample-backups.ts";
import { sampleBackend, scenarioFrom } from "./sample-backend.ts";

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
    expect(status.late).toBe(state === "late");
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
  expect(restored.kind === "restored" && restored.safetyCopy).toEqual(
    recent[0]?.id,
  );
  expect(folders).toEqual({
    folders: [{ name: "Comics", place: "Internal storage" }],
    putOff: false,
  });
  expect(putOff.putOff).toBe(true);
  if (restored.kind === "restored") {
    expect(await backend.undoRestore(restored.safetyCopy)).toBe("undone");
  }
  expect((await backend.foldersToLink()).folders).toEqual([]);
});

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
  expect(
    await undoFails.undoRestore({ place: "homeBackups", file: "copy" }),
  ).toBe("failed");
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

test("ignores an unknown backups, restore or undo scenario", () => {
  const scenario = scenarioFrom(
    new URLSearchParams("backups=sideways&restore=sideways&undo=sideways"),
  );

  expect([scenario.backups, scenario.restore, scenario.undo]).toEqual([
    "none",
    "succeeds",
    "succeeds",
  ]);
});
