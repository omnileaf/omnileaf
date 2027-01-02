import { expect, test, vi } from "vitest";

import type {
  BackupsFolderPick,
  BackupSettingsChange,
  BackupStatus,
  ChosenBackup,
  OpenedBackup,
} from "#lib/ipc/bindings.ts";
import type { Notice, UndoOffer } from "#lib/notices/notices.ts";
import {
  applyBackupSettings,
  sampleBackupCommands,
} from "#lib/sample-library/sample-backups.ts";

import { BackupsPage } from "./backups-page.svelte.ts";
import { RestoreFlow } from "./restore-flow.svelte.ts";
import { SaveCopy } from "./save-copy.svelte.ts";

type Choice = Parameters<typeof sampleBackupCommands>[0];

const ok = <Data>(data: Data) => ({ status: "ok", data }) as const;

function heard() {
  const shown: Notice[] = [];
  const offers: UndoOffer[] = [];
  return {
    shown,
    offers,
    notices: {
      show: (notice: Notice) => {
        shown.push(notice);
      },
      withdraw: vi.fn(),
      offerUndo: (offer: UndoOffer) => {
        offers.push(offer);
      },
    },
  };
}

function answered<Args extends unknown[], Data>(
  command: (...args: Args) => Data,
): (
  ...args: Args
) => Promise<{ readonly status: "ok"; readonly data: Awaited<Data> }> {
  return async (...args) => ok(await command(...args));
}

const NEVER_BACKED_UP: BackupStatus = {
  settings: { on: true, every: "day", keep: "seven" },
  lastBackup: null,
  destination: "homeBackups",
  chosenFolder: null,
  failure: null,
  late: false,
  folderProblem: null,
  historyLeftOut: null,
  coversLeftOut: null,
  stoppedSinceMs: null,
};

function sample(change: Partial<Choice> = {}) {
  const { commands } = sampleBackupCommands({
    state: "recent",
    restore: "succeeds",
    undo: "succeeds",
    backUpNow: "written",
    copy: "saved",
    hidesAdult: () => false,
    restoreCommitted: () => undefined,
    ...change,
  });
  return {
    chooseBackup: answered(commands.chooseBackup),
    chooseRecentBackup: answered(commands.chooseRecentBackup),
    chooseAtHome: answered(
      async () => (await commands.chooseHomeBackup([])).chosen,
    ),
    openSealedBackup: answered(commands.openSealedBackup),
    discardChosenBackup: async (handle: string) => {
      await commands.discardChosenBackup(handle);
    },
    restoreBackup: answered(commands.restoreBackup),
    undoRestore: answered(commands.undoRestore),
    backUpNow: answered(commands.backUpNow),
    saveBackupCopy: answered(commands.saveBackupCopy),
    chooseBackupsFolder: answered(commands.chooseBackupsFolder),
    recentBackups: answered(commands.recentBackups),
    foldersToLink: answered(commands.foldersToLink),
    putOffLinkingFolders: answered(commands.putOffLinkingFolders),
    automaticBackups: answered(() => NEVER_BACKED_UP),
    changeAutomaticBackups: answered((settings: BackupSettingsChange) => ({
      ...NEVER_BACKED_UP,
      settings: applyBackupSettings(NEVER_BACKED_UP.settings, settings),
    })),
  };
}

function restoreFlow(change: Partial<Choice> = {}, offersUndo = true) {
  const said = heard();
  const changed = vi.fn(() => Promise.resolve());
  const flow = new RestoreFlow(
    sample(change),
    () => said.notices,
    changed,
    () => offersUndo,
  );
  return { flow, said, changed };
}

test("keeps the previewed backup when choosing another is left, and drops it once another is read", async () => {
  const commands = sample();
  const answers = [
    commands.chooseBackup,
    answered((): ChosenBackup => ({ kind: "cancelled" })),
    answered((): ChosenBackup => ({ kind: "refused", refusal: "damaged" })),
  ];
  const discarded: string[] = [];
  const flow = new RestoreFlow(
    {
      ...commands,
      chooseBackup: () => (answers.shift() ?? commands.chooseBackup)(),
      discardChosenBackup: (handle) => {
        discarded.push(handle);
        return Promise.resolve();
      },
    },
    () => heard().notices,
    () => Promise.resolve(),
    () => true,
  );
  await flow.choose({ kind: "file" });
  const previewed = flow.step;

  await flow.choose({ kind: "file" });
  const afterLeaving = flow.step;
  await flow.choose({ kind: "file" });

  expect(previewed.kind).toBe("preview");
  expect(afterLeaving).toEqual(previewed);
  expect(flow.step.kind).toBe("idle");
  expect(discarded).toEqual([
    previewed.kind === "preview" ? previewed.handle : undefined,
  ]);
});

test("tries the newest backup at home again the way its page asks", async () => {
  const said = heard();
  const retry = vi.fn();
  const flow = new RestoreFlow(
    sample({ leftInHome: true, restore: "fails" }),
    () => said.notices,
    () => Promise.resolve(),
    () => true,
    { retry },
  );

  await flow.choose({ kind: "home" });
  await flow.confirm();
  said.shown[0]?.action?.run();

  expect(retry).toHaveBeenCalledWith({ kind: "home" });
});

test("restores through the preview, then offers Undo, which says the restore was undone", async () => {
  const { flow, said, changed } = restoreFlow();

  await flow.choose({ kind: "file" });
  expect(flow.step).toMatchObject({ kind: "preview", isRestoring: false });
  expect(flow.step.kind === "preview" && flow.step.preview.readSince).toBe(
    true,
  );
  await flow.confirm();

  expect(flow.step.kind).toBe("idle");
  expect(changed).toHaveBeenCalledExactlyOnceWith([
    { name: "Comics", place: "Internal storage" },
    { name: "Manga", place: "SD card" },
  ]);
  expect(said.offers.map(({ title }) => title)).toEqual(["Library restored"]);
  said.offers[0]?.undo();
  await vi.waitFor(() => {
    expect(said.shown.map(({ title }) => title)).toEqual(["Restore undone"]);
  });
});

test("keeps a failed Undo on screen until it is closed", async () => {
  const { flow, said } = restoreFlow({ undo: "fails" });
  await flow.choose({ kind: "file" });
  await flow.confirm();

  said.offers[0]?.undo();

  await vi.waitFor(() => {
    expect(said.shown[0]).toMatchObject({
      tone: "warning",
      title:
        "Couldn’t undo. Your earlier library is in Recent as Before restoring.",
    });
  });
  expect(said.shown[0]?.mayLapse).toBeUndefined();
});

test("tells Undo leaves out history the safety copy could not hold", async () => {
  const { flow, said } = restoreFlow({ restore: "trimmed" });
  await flow.choose({ kind: "file" });
  await flow.confirm();

  expect(said.offers[0]?.body).toMatch(/^Undo won’t bring back reading/u);
});

test("says nothing about what Undo leaves out while Undo is not offered", async () => {
  const { flow, said } = restoreFlow({ restore: "trimmed" }, false);
  await flow.choose({ kind: "file" });
  await flow.confirm();

  expect(said.offers[0]?.title).toBe("Library restored");
  expect(said.offers[0]?.body).toBeUndefined();
});

test("asks for the password, keeps the wrong one for another try, then previews", async () => {
  const { flow } = restoreFlow({ restore: "password" });
  await flow.choose({ kind: "file" });
  expect(flow.step).toMatchObject({ kind: "password", problem: undefined });

  await flow.open("harbour-gate");
  expect(flow.step).toMatchObject({ kind: "password", problem: "wrong" });
  flow.forgetPasswordProblem();
  expect(flow.step).toMatchObject({ problem: undefined });

  await flow.open("sample password");
  expect(flow.step.kind).toBe("preview");
});

test("refuses a file that isn't a backup, a damaged one and one from a newer app as notices", async () => {
  for (const [restore, title] of [
    ["notbackup", "That file isn’t an Omnileaf backup."],
    ["damaged", "This backup is damaged and can’t be read."],
    [
      "newer",
      "This backup is from a newer Omnileaf. Update the app, then try again.",
    ],
  ] as const) {
    const { flow, said } = restoreFlow({ restore });
    await flow.choose({ kind: "file" });
    expect(flow.step.kind).toBe("idle");
    expect(said.shown.map((notice) => notice.title)).toEqual([title]);
  }
});

test("says why a file with a password was refused once it was opened, and lets go of it", async () => {
  for (const [refusal, title] of [
    ["damaged", "This backup is damaged and can’t be read."],
    [
      "fromNewerApp",
      "This backup is from a newer Omnileaf. Update the app, then try again.",
    ],
    ["unreadable", "Couldn’t read that backup."],
  ] as const) {
    const said = heard();
    const flow = new RestoreFlow(
      {
        ...sample({ restore: "password" }),
        openSealedBackup: answered((): OpenedBackup => ({
          kind: "refused",
          refusal,
        })),
      },
      () => said.notices,
      () => Promise.resolve(),
      () => true,
    );
    await flow.choose({ kind: "file" });
    await flow.open("sample password");
    expect(flow.step.kind).toBe("idle");
    expect(said.shown.map((notice) => notice.title)).toEqual([title]);
  }
});

test("tells a restore that failed or found a book open, and offers to try again after a failure", async () => {
  const failed = restoreFlow({ restore: "fails" });
  await failed.flow.choose({ kind: "file" });
  await failed.flow.confirm();
  expect(failed.said.shown[0]).toMatchObject({
    title: "Couldn’t restore. Nothing changed.",
    action: { label: "Try again" },
  });
  failed.said.shown[0]?.action?.run();
  await vi.waitFor(() => {
    expect(failed.flow.step.kind).toBe("preview");
  });

  const open = restoreFlow({ restore: "bookopen" });
  await open.flow.choose({ kind: "file" });
  await open.flow.confirm();
  expect(open.said.shown[0]?.title).toBe(
    "Close the book you’re reading, then restore.",
  );
});

test("says a copy of the library couldn't be kept first, and offers to try again", async () => {
  const { flow, said } = restoreFlow({ restore: "notkept" });
  await flow.choose({ kind: "file" });
  await flow.confirm();

  expect(flow.step.kind).toBe("idle");
  expect(said.shown[0]).toMatchObject({
    title: "Couldn’t keep a copy of your library first. Nothing changed.",
    action: { label: "Try again" },
  });
});

test("asks for the backup again once the one chosen is no longer held", async () => {
  const commands = sample();
  const said = heard();
  const flow = new RestoreFlow(
    commands,
    () => said.notices,
    () => Promise.resolve(),
    () => true,
  );
  await flow.choose({ kind: "file" });
  if (flow.step.kind === "preview") {
    await commands.discardChosenBackup(flow.step.handle);
  }

  await flow.confirm();

  expect(flow.step.kind).toBe("idle");
  expect(said.shown).toHaveLength(1);
  expect(said.shown[0]?.title).toBe(
    "Couldn’t restore. Choose the backup again.",
  );
  expect(said.shown[0]?.action).toBeUndefined();
});

test("lets go of the chosen backup on Cancel", async () => {
  const commands = sample();
  const discard = vi.spyOn(commands, "discardChosenBackup");
  const flow = new RestoreFlow(
    commands,
    () => heard().notices,
    () => Promise.resolve(),
    () => true,
  );
  await flow.choose({ kind: "file" });

  flow.cancel();

  expect(flow.step.kind).toBe("idle");
  expect(discard).toHaveBeenCalledOnce();
});

test("says Backed up, a backup a restore stopped, and a full phone without Try again, after Back up now", async () => {
  const written = heard();
  await new BackupsPage(sample(), () => written.notices).backUpNow();
  expect(written.shown.map(({ title }) => title)).toEqual(["Backed up"]);

  const stopped = heard();
  await new BackupsPage(
    sample({ backUpNow: "stopped" }),
    () => stopped.notices,
  ).backUpNow();
  expect(stopped.shown[0]).toMatchObject({
    tone: "plain",
    title: "Backup stopped",
  });
  expect(stopped.shown[0]?.action).toBeUndefined();

  const full = heard();
  await new BackupsPage(
    sample({ backUpNow: "full" }),
    () => full.notices,
  ).backUpNow();
  expect(full.shown[0]).toMatchObject({
    title: "Couldn’t back up. This phone is out of space.",
  });
  expect(full.shown[0]?.action).toBeUndefined();

  const failed = heard();
  await new BackupsPage(
    sample({ backUpNow: "fails" }),
    () => failed.notices,
  ).backUpNow();
  expect(failed.shown[0]).toMatchObject({
    title: "Couldn’t back up. Nothing was saved.",
    action: { label: "Try again" },
  });
});

test.each(["cancel", "dispose"] as const)(
  "a %s while a password is tried lets go of the backup at once, and its late answer shows nothing",
  async (leave) => {
    const base = sample({ restore: "password" });
    const tried = Promise.withResolvers<undefined>();
    const discard = vi.fn(base.discardChosenBackup);
    const said = heard();
    const flow = new RestoreFlow(
      {
        ...base,
        openSealedBackup: async (...asked) => {
          await tried.promise;
          return base.openSealedBackup(...asked);
        },
        discardChosenBackup: discard,
      },
      () => said.notices,
      () => Promise.resolve(),
      () => true,
    );
    await flow.choose({ kind: "file" });
    const opening = flow.open("sample password");
    flow.forgetPasswordProblem();

    flow[leave]();
    const discardedAtOnce = discard.mock.calls.length;
    tried.resolve(undefined);
    await opening;

    expect(discardedAtOnce).toBe(1);
    expect(discard).toHaveBeenCalledTimes(1);
    expect(flow.step.kind).toBe("idle");
    expect(said.shown).toEqual([]);
  },
);

test("typing while a password is tried still takes its answer", async () => {
  const { flow } = restoreFlow({ restore: "password" });
  await flow.choose({ kind: "file" });
  await flow.open("another");
  const opening = flow.open("sample password");

  flow.forgetPasswordProblem();
  await opening;

  expect(flow.step.kind).toBe("preview");
});

test("saves a copy only once both passwords agree, and says where it went", async () => {
  const said = heard();
  const save = vi.fn(sample().saveBackupCopy);
  const copy = new SaveCopy(
    save,
    () => said.notices,
    () => false,
  );
  copy.open();

  copy.type("harbour-gate");
  expect(copy.asksToConfirm).toBe(true);
  copy.confirmation = "harbour";
  expect(copy.isMismatched).toBe(false);
  expect(copy.canSave).toBe(false);
  copy.confirmation = "harbor-gate";
  expect(copy.isMismatched).toBe(true);
  await copy.saveCopy();
  expect(save).not.toHaveBeenCalled();

  copy.confirmation = "harbour-gate";
  await copy.saveCopy();

  expect(save).toHaveBeenCalledWith("harbour-gate");
  expect(copy.isOpen).toBe(false);
  expect(copy.password).toBe("");
  expect(said.shown.map(({ title }) => title)).toEqual([
    "Saved to Drive › Backups",
  ]);
});

test("holds back a password of only spaces, as the command counts it empty", async () => {
  const save = vi.fn(sample().saveBackupCopy);
  const copy = new SaveCopy(
    save,
    () => heard().notices,
    () => false,
  );
  copy.open();

  copy.type("   ");
  copy.confirmation = "   ";
  await copy.saveCopy();

  expect(copy.isOnlySpaces).toBe(true);
  expect(copy.canSave).toBe(false);
  expect(save).not.toHaveBeenCalled();
  copy.type(" a ");
  expect(copy.isOnlySpaces).toBe(false);
});

test("saves a copy without a password, keeps the sheet when the picker is cancelled", async () => {
  const save = vi.fn(sample({ copy: "cancelled" }).saveBackupCopy);
  const copy = new SaveCopy(
    save,
    () => heard().notices,
    () => false,
  );
  copy.open();

  await copy.saveCopy();

  expect(save).toHaveBeenCalledWith(null);
  expect(copy.isOpen).toBe(true);
});

test("says a copy failed and offers to try again", async () => {
  const said = heard();
  const copy = new SaveCopy(
    sample({ copy: "fails" }).saveBackupCopy,
    () => said.notices,
    () => false,
  );
  copy.open();
  await copy.saveCopy();

  expect(copy.isOpen).toBe(false);
  expect(said.shown[0]).toMatchObject({
    title: "Couldn’t save the copy.",
    action: { label: "Try again" },
  });
  said.shown[0]?.action?.run();
  expect(copy.isOpen).toBe(true);
});

test.each([
  ["nameTaken", "Can’t replace this file here. Choose another name."],
  ["placeRefused", "Can't save here. Choose another place."],
] as const)("says where a copy could not go: %s", async (failure, title) => {
  const said = heard();
  const copy = new SaveCopy(
    answered(() => ({ kind: "failed" as const, failure })),
    () => said.notices,
    () => false,
  );
  copy.open();
  await copy.saveCopy();

  expect(said.shown[0]).toMatchObject({
    title,
    action: { label: "Try again" },
  });
});

test("publishes status while Recent is still waiting for its provider", async () => {
  const provider =
    Promise.withResolvers<
      Awaited<ReturnType<ReturnType<typeof sample>["recentBackups"]>>
    >();
  const page = new BackupsPage(
    { ...sample(), recentBackups: () => provider.promise },
    () => heard().notices,
  );

  const loading = page.load();

  await vi.waitFor(() => {
    expect(page.status).toEqual(NEVER_BACKED_UP);
  });
  expect(page.recent).toEqual([]);
  provider.resolve(ok([]));
  await loading;
});

test("serializes changes and backup, leaving older status reads behind", async () => {
  const stale = Promise.withResolvers<ReturnType<typeof ok<BackupStatus>>>();
  const written = Promise.withResolvers<ReturnType<typeof ok<BackupStatus>>>();
  const base = sample();
  const read = vi
    .fn(base.automaticBackups)
    .mockImplementationOnce(base.automaticBackups)
    .mockReturnValueOnce(stale.promise);
  const change = vi
    .fn(base.changeAutomaticBackups)
    .mockReturnValueOnce(written.promise);
  const backUp = vi.fn(base.backUpNow);
  const page = new BackupsPage(
    {
      ...base,
      automaticBackups: read,
      changeAutomaticBackups: change,
      backUpNow: backUp,
    },
    () => heard().notices,
  );
  await page.load();

  const loading = page.load();
  const changing = page.change({ keep: "thirty" });
  await page.change({ every: "week" });
  await page.backUpNow();
  written.resolve(
    ok({
      ...NEVER_BACKED_UP,
      settings: { ...NEVER_BACKED_UP.settings, keep: "thirty" },
    }),
  );
  await changing;
  stale.resolve(ok(NEVER_BACKED_UP));
  await loading;

  expect(change).toHaveBeenCalledOnce();
  expect(backUp).not.toHaveBeenCalled();
  expect(page.status?.settings.keep).toBe("thirty");
});

test("lets the settings change while a backup runs, then shows the backup that ended during the change", async () => {
  const base = sample();
  const backedUp =
    Promise.withResolvers<Awaited<ReturnType<typeof base.backUpNow>>>();
  const changed = Promise.withResolvers<ReturnType<typeof ok<BackupStatus>>>();
  const settings = { on: true, every: "week", keep: "seven" } as const;
  const lastBackup = {
    atMs: 2,
    place: "homeBackups",
    location: null,
  } as const;
  const read = vi
    .fn(base.automaticBackups)
    .mockResolvedValueOnce(ok(NEVER_BACKED_UP))
    .mockResolvedValue(ok({ ...NEVER_BACKED_UP, settings, lastBackup }));
  const page = new BackupsPage(
    {
      ...base,
      automaticBackups: read,
      changeAutomaticBackups: () => changed.promise,
      backUpNow: () => backedUp.promise,
    },
    () => heard().notices,
  );
  await page.load();

  const backingUp = page.backUpNow();
  const changing = page.change({ every: "week" });
  const during = page.status;
  backedUp.resolve(ok({ kind: "written", place: "homeBackups" }));
  await Promise.resolve();
  changed.resolve(ok({ ...NEVER_BACKED_UP, settings }));
  await Promise.all([backingUp, changing]);

  expect(during?.settings.every).toBe("week");
  expect(page.status).toEqual({ ...NEVER_BACKED_UP, settings, lastBackup });
});

test("shows where backups go from now on once a folder is chosen for them", async () => {
  const base = sample();
  const chosen: BackupStatus = {
    ...NEVER_BACKED_UP,
    destination: "chosenFolder",
    chosenFolder: "SD card › Safe",
  };
  const onRead = vi.fn();
  const page = new BackupsPage(
    {
      ...base,
      automaticBackups: vi
        .fn(base.automaticBackups)
        .mockResolvedValueOnce(ok(NEVER_BACKED_UP))
        .mockResolvedValue(ok(chosen)),
      recentBackups: vi
        .fn(base.recentBackups)
        .mockImplementationOnce(base.recentBackups)
        .mockResolvedValue(ok([])),
    },
    () => heard().notices,
    onRead,
  );
  await page.load();
  const listedBefore = page.recent.length;
  onRead.mockClear();

  await page.chooseFolder();

  expect(listedBefore).toBeGreaterThan(0);
  expect(page.status).toEqual(chosen);
  expect(page.recent).toEqual([]);
  expect(onRead).toHaveBeenCalledOnce();
});

test("asks for one folder at a time, and says nothing when the picker is left", async () => {
  const picker =
    Promise.withResolvers<ReturnType<typeof ok<BackupsFolderPick>>>();
  const base = sample();
  const choose = vi.fn(() => picker.promise);
  const read = vi.fn(base.automaticBackups);
  const said = heard();
  const page = new BackupsPage(
    { ...base, chooseBackupsFolder: choose, automaticBackups: read },
    () => said.notices,
  );

  const choosing = page.chooseFolder();
  await page.chooseFolder();
  picker.resolve(ok("cancelled"));
  await choosing;
  await page.chooseFolder();

  expect(choose).toHaveBeenCalledTimes(2);
  expect(read).not.toHaveBeenCalled();
  expect(said.shown.map(({ title }) => title)).toEqual([]);
});

test("says a folder the app can only read is no place for backups, and keeps showing where they go", async () => {
  const base = sample({ folder: "readonly" });
  const read = vi.fn(base.automaticBackups);
  const said = heard();
  const page = new BackupsPage(
    { ...base, automaticBackups: read },
    () => said.notices,
  );

  await page.chooseFolder();

  expect(said.shown.map(({ title }) => title)).toEqual([
    "Omnileaf can only read that folder. Choose another one.",
  ]);
  expect(read).not.toHaveBeenCalled();
});

test("says a chosen folder could not be used and keeps showing where backups go", async () => {
  const base = sample();
  const said = heard();
  const page = new BackupsPage(
    {
      ...base,
      chooseBackupsFolder: () =>
        Promise.resolve({
          status: "error",
          error: { code: "internal", message: "refused" },
        }),
    },
    () => said.notices,
  );
  await page.load();

  await page.chooseFolder();

  expect(said.shown.map(({ title }) => title)).toEqual([
    "Couldn’t use that folder. Try again.",
  ]);
  expect(page.status).toEqual(NEVER_BACKED_UP);
});

test("discards a picker result that comes back after leaving Backups", async () => {
  const base = sample();
  const picker =
    Promise.withResolvers<Awaited<ReturnType<typeof base.chooseBackup>>>();
  const discard = vi.fn(base.discardChosenBackup);
  const flow = new RestoreFlow(
    {
      ...base,
      chooseBackup: () => picker.promise,
      discardChosenBackup: discard,
    },
    () => heard().notices,
    () => Promise.resolve(),
    () => true,
  );

  const choosing = flow.choose({ kind: "file" });
  flow.dispose();
  const chosen = await base.chooseBackup();
  picker.resolve(chosen);
  await choosing;

  expect(discard).toHaveBeenCalledWith("sample-1");
  expect(flow.step.kind).toBe("idle");
});

test("withdraws both retry notices and prevents their actions after leaving Backups", async () => {
  const said = heard();
  const broken = sample({ restore: "fails", copy: "fails" });
  const choose = vi.fn(broken.chooseBackup);
  const flow = new RestoreFlow(
    { ...broken, chooseBackup: choose },
    () => said.notices,
    () => Promise.resolve(),
    () => true,
  );
  const copy = new SaveCopy(
    broken.saveBackupCopy,
    () => said.notices,
    () => false,
  );
  await flow.choose({ kind: "file" });
  await flow.confirm();
  copy.open();
  await copy.saveCopy();

  flow.dispose();
  copy.dispose();
  for (const notice of said.shown) {
    notice.action?.run();
    expect(said.notices.withdraw).toHaveBeenCalledWith(notice);
  }

  expect(choose).toHaveBeenCalledOnce();
  expect(copy.isOpen).toBe(false);
});

test("confirms the safety preview with its handle, without reopening the Recent file", async () => {
  const base = sample();
  const said = heard();
  const restore = vi.fn(base.restoreBackup);
  const undo = vi.fn(base.undoRestore);
  const flow = new RestoreFlow(
    { ...base, restoreBackup: restore, undoRestore: undo },
    () => said.notices,
    () => Promise.resolve(),
    () => true,
  );
  await base.chooseBackup();
  await base.restoreBackup("sample-1");
  const recent = await base.recentBackups();
  const safety = recent.data.find(({ kind }) => kind === "beforeRestoring");
  if (safety === undefined) {
    throw new Error("the sample restore must leave a safety copy");
  }

  await flow.choose({ kind: "recent", id: safety.id });
  expect(flow.usesSafetyCopy).toBe(true);
  flow.cancel();
  expect(await base.restoreBackup("sample-2")).toEqual(ok({ kind: "expired" }));

  await flow.choose({ kind: "recent", id: safety.id });
  await flow.confirm();

  expect(restore).toHaveBeenCalledExactlyOnceWith("sample-3");
  expect(undo).not.toHaveBeenCalled();
  expect(said.shown.map(({ title }) => title)).toEqual(["Restore undone"]);
});

test("keeps regular Recent backups on the normal restore path", async () => {
  const base = sample();
  const said = heard();
  const flow = new RestoreFlow(
    base,
    () => said.notices,
    () => Promise.resolve(),
    () => true,
  );
  const recent = await base.recentBackups();
  const regular = recent.data.find(({ kind }) => kind === "automatic");
  if (regular === undefined) {
    throw new Error("the sample must have an automatic backup");
  }

  await flow.choose({ kind: "recent", id: regular.id });
  expect(flow.usesSafetyCopy).toBe(false);
  expect(
    await base.undoRestore({ id: regular.id, digest: regular.id.file }),
  ).toEqual(ok("failed"));
  flow.cancel();

  expect(flow.step.kind).toBe("idle");
  expect(await base.restoreBackup("sample-1")).toEqual(ok({ kind: "expired" }));
});

test("a delayed settings write cannot be overwritten by stale values across mounts", async () => {
  const base = sample();
  let current = NEVER_BACKED_UP.settings;
  const queued = Promise.withResolvers<undefined>();
  const started = Promise.withResolvers<undefined>();
  const change = answered(async (settings: BackupSettingsChange) => {
    if (settings.on === false) {
      started.resolve(undefined);
    }
    await queued.promise;
    current = applyBackupSettings(current, settings);
    return { ...NEVER_BACKED_UP, settings: current };
  });
  const commands = {
    ...base,
    changeAutomaticBackups: change,
    automaticBackups: answered(() => ({
      ...NEVER_BACKED_UP,
      settings: current,
    })),
  };
  const first = new BackupsPage(commands, () => heard().notices);
  await first.load();
  const turningOff = first.change({ on: false });
  await started.promise;
  first.dispose();
  const reopened = new BackupsPage(commands, () => heard().notices);
  await reopened.load();
  expect(reopened.status?.settings.on).toBe(true);

  const frequency = reopened.change({ every: "week" });
  queued.resolve(undefined);
  await Promise.all([turningOff, frequency]);

  expect(reopened.status?.settings).toEqual({
    on: false,
    every: "week",
    keep: "seven",
  });
});

test("changing Keep refreshes Recent and refuses an older response", async () => {
  const base = sample();
  const old = await base.recentBackups();
  const five = [...old.data, ...old.data.slice(0, 2)];
  const stale = Promise.withResolvers<typeof old>();
  const recent = vi
    .fn(base.recentBackups)
    .mockResolvedValueOnce(ok(five))
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(old);
  const page = new BackupsPage(
    { ...base, recentBackups: recent },
    () => heard().notices,
  );
  await page.load();
  expect(page.recent).toHaveLength(5);

  const loading = page.load();
  await page.change({ keep: "three" });
  stale.resolve(ok(five));
  await loading;

  expect(recent).toHaveBeenCalledTimes(3);
  expect(page.recent).toHaveLength(3);
});
