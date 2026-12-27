import { afterEach, expect, test, vi } from "vitest";

import { rememberBackupNoticeWords } from "./backup-notice-words.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

test("hands Android every word a notification of backup work may say", async () => {
  const remember = vi.fn(() =>
    Promise.resolve({ status: "ok", data: null } as const),
  );

  await rememberBackupNoticeWords("en", remember);

  expect(remember).toHaveBeenCalledWith({
    progressChannel: "Backup progress",
    resultsChannel: "Backup results",
    gettingFile: "Getting the backup…",
    restoring: "Restoring…",
    undoing: "Undoing…",
    backingUp: "Backing up…",
    savingCopy: "Saving a copy…",
    fileReady: "Backup ready",
    fileUnreadable: "Couldn’t read that backup.",
    restored: "Library restored",
    notRestored: "Couldn’t restore. Nothing changed.",
    undone: "Restore undone",
    notUndone: "Couldn’t undo. Nothing changed.",
    backedUp: "Backed up",
    notBackedUp: "Couldn’t back up. Nothing was saved.",
    copySaved: "Copy saved",
    copyNotSaved: "Couldn’t save the copy.",
    stopped: "Backups stopped",
  });
});

test("reports words the phone turns down", async () => {
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const error = {
    code: "internal",
    message: "something went wrong inside the app",
  } as const;

  await rememberBackupNoticeWords("en", () =>
    Promise.resolve({ status: "error", error }),
  );

  expect(reported).toHaveBeenCalledWith(error);
});
