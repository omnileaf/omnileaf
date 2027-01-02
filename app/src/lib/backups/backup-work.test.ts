import { expect, test, vi } from "vitest";

import type {
  AutomaticBackups,
  BackupWork,
  BackupWorkList,
  BackupWorkOutcome,
  FailureKind,
} from "#lib/ipc/bindings.ts";
import { FakeBackupWork } from "#lib/ipc/fake-backup-work.ts";
import type { Notice, UndoOffer } from "#lib/notices/notices.ts";
import {
  automaticBackupsWith,
  type BackUpNowScenario,
  type CopyScenario,
  type RestoreScenario,
  sampleBackupCommands,
  type UndoScenario,
} from "#lib/sample-library/sample-backups.ts";

import { backupResultsTeller } from "./backup-results.ts";
import { BackupWorks, type PageBackupWork } from "./backup-work.svelte.ts";
import { BackupsPage } from "./backups-page.svelte.ts";
import { RestoreFlow } from "./restore-flow.svelte.ts";
import { SaveCopy } from "./save-copy.svelte.ts";

interface Scenario {
  readonly restore?: RestoreScenario;
  readonly undo?: UndoScenario;
  readonly backUpNow?: BackUpNowScenario;
  readonly copy?: CopyScenario;
  readonly isFirstLaunch?: boolean;
}

const DAILY_BACKUPS: AutomaticBackups = {
  on: true,
  every: "day",
  keep: "seven",
};

const ok = <Data>(data: Data) => ({ status: "ok", data }) as const;

/** An app with one follower of its backup work, whose commands wait until each is let through. */
function app(scenario: Scenario = {}) {
  const heard = new Set<(list: BackupWorkList) => void>();
  const work = new FakeBackupWork((list) => {
    for (const hear of heard) {
      hear(list);
    }
  });
  const { commands } = sampleBackupCommands({
    state: "recent",
    restore: "succeeds",
    undo: "succeeds",
    backUpNow: "written",
    copy: "saved",
    ...scenario,
    hidesAdult: () => false,
    isFirstLaunch: () => scenario.isFirstLaunch === true,
    restoreCommitted: () => undefined,
  });
  const gates: (() => void)[] = [];
  const waits = { isOn: false };
  const gated =
    <Args extends unknown[], Answer>(command: (...args: Args) => Answer) =>
    async (...args: Args): Promise<Awaited<Answer>> => {
      if (waits.isOn) {
        await new Promise<void>((open) => {
          gates.push(open);
        });
      }
      return await command(...args);
    };
  const tracked = work.tracking({
    backUpNow: gated(() =>
      nextBackup.failure === undefined
        ? commands.backUpNow()
        : { kind: "failed" as const, failure: nextBackup.failure },
    ),
    saveBackupCopy: gated(commands.saveBackupCopy),
    chooseBackup: gated(commands.chooseBackup),
    chooseRecentBackup: gated(commands.chooseRecentBackup),
    chooseHomeBackup: gated(commands.chooseHomeBackup),
    openSealedBackup: gated(commands.openSealedBackup),
    restoreBackup: gated(commands.restoreBackup),
    undoRestore: gated(commands.undoRestore),
    chooseBackupsFolder: commands.chooseBackupsFolder,
  });
  const answered =
    <Args extends unknown[], Data>(command: (...args: Args) => Data) =>
    async (...args: Args) =>
      ok(await command(...args));
  const discarded: string[] = [];
  const asked = {
    backUpNow: answered(tracked.backUpNow),
    saveBackupCopy: answered(tracked.saveBackupCopy),
    chooseBackup: answered(tracked.chooseBackup),
    chooseRecentBackup: answered(tracked.chooseRecentBackup),
    openSealedBackup: answered(tracked.openSealedBackup),
    restoreBackup: answered(tracked.restoreBackup),
    undoRestore: answered(tracked.undoRestore),
    discardChosenBackup: (handle: string) => {
      discarded.push(handle);
      return Promise.resolve();
    },
    chooseBackupsFolder: answered(tracked.chooseBackupsFolder),
    recentBackups: answered(commands.recentBackups),
    foldersToLink: answered(commands.foldersToLink),
    putOffLinkingFolders: answered(commands.putOffLinkingFolders),
    automaticBackups: answered(() => {
      statusReads += 1;
      return automaticBackupsWith(DAILY_BACKUPS);
    }),
    changeAutomaticBackups: answered(() => {
      throw new Error("the page under test changes no settings");
    }),
  };
  const shown: Notice[] = [];
  const offers: UndoOffer[] = [];
  const withdrawn: Notice[] = [];
  const nextBackup: { failure?: FailureKind | undefined } = {};
  let statusReads = 0;
  const notices = {
    show: (notice: Notice) => {
      shown.push(notice);
    },
    withdraw: (notice: Notice) => {
      withdrawn.push(notice);
    },
    offerUndo: (offer: UndoOffer) => {
      offers.push(offer);
    },
  };
  const sight = { isSeen: true, isBookOpen: false };
  const taking: { meanwhile: () => void } = { meanwhile: () => undefined };
  const open = () => {
    const works = new BackupWorks(
      {
        read: () => Promise.resolve(work.commands.backupWork()),
        listen: (hear) => {
          heard.add(hear);
          return Promise.resolve(() => {
            heard.delete(hear);
          });
        },
        take: (id) => {
          const taken = work.commands.takeBackupResult(id);
          taking.meanwhile();
          return Promise.resolve(taken);
        },
        cancel: (id) => Promise.resolve(work.commands.cancelBackupFetch(id)),
      },
      { isSeen: () => sight.isSeen, isBookOpen: () => sight.isBookOpen },
    );
    const stop = works.start(
      backupResultsTeller({
        commands: asked,
        works: works.unheld,
        notices: () => notices,
        offersUndo: () => scenario.isFirstLaunch !== true,
        isUndoOn: () => true,
        usesStandIns: () => false,
      }),
    );
    return { works, stop };
  };
  const { works, stop } = open();
  const restoreFlow = (of: PageBackupWork = works) =>
    new RestoreFlow(
      asked,
      () => notices,
      () => Promise.resolve(),
      () => true,
      { works: of },
    );
  const copy = (of = works) =>
    new SaveCopy(
      asked.saveBackupCopy,
      () => notices,
      () => false,
      of,
    );
  const backupsPage = (of = works) =>
    new BackupsPage(asked, () => notices, undefined, of);
  return {
    work,
    works,
    sight,
    taking,
    shown,
    offers,
    withdrawn,
    nextBackup,
    statusReads: () => statusReads,
    discarded,
    restoreFlow,
    copy,
    backupsPage,
    hold: () => {
      waits.isOn = true;
    },
    letThrough: () => {
      waits.isOn = false;
      for (const gate of gates.splice(0)) {
        gate();
      }
    },
    /** Commands asked from now on answer at once, while those already asked never do. */
    loseAnswers: () => {
      waits.isOn = false;
      gates.splice(0);
    },
    /** The page is loaded again: every object of the page before is gone. */
    reload: () => {
      stop();
      return open().works;
    },
    isListed: () => work.commands.backupWork(),
    /** Nothing more is heard of the work until it is let on, as when an event arrives after the answer it tells of. */
    delayEvents: () => {
      const hearing = [...heard];
      const late: BackupWorkList[] = [];
      heard.clear();
      heard.add((list) => {
        late.push(list);
      });
      return () => {
        for (const list of late) {
          for (const hear of hearing) {
            hear(list);
          }
        }
      };
    },
  };
}

const titles = (notices: readonly { readonly title: string }[]) =>
  notices.map(({ title }) => title);

/** Long enough for every answer already given to be heard. */
async function settled(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

async function leftMidRestore(scenario: Scenario = {}) {
  const at = app(scenario);
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });
  at.hold();
  const restoring = flow.confirm();
  flow.dispose();
  return { ...at, restoring };
}

test("a restore that ends after its page was left is told once, with its Undo", async () => {
  const { restoring, letThrough, offers, shown } = await leftMidRestore();

  letThrough();
  await restoring;

  await vi.waitFor(() => {
    expect(titles(offers)).toEqual(["Library restored"]);
  });
  offers[0]?.undo();
  await vi.waitFor(() => {
    expect(titles(shown)).toEqual(["Restore undone"]);
  });
  await settled();
  expect(offers).toHaveLength(1);
  expect(offers[0]?.waitsWhileHidden).toBe(true);
  expect(shown).toHaveLength(1);
});

test("a restore that fails after its page was left says so with no try the reader could not follow", async () => {
  const { restoring, letThrough, shown } = await leftMidRestore({
    restore: "fails",
  });

  letThrough();
  await restoring;

  await vi.waitFor(() => {
    expect(titles(shown)).toEqual(["Couldn’t restore. Nothing changed."]);
  });
  expect(shown[0]?.action).toBeUndefined();
});

test("Back up now that ends after its page was left is told once, and a failure can be tried again", async () => {
  for (const [backUpNow, title] of [
    ["written", "Backed up"],
    ["stopped", "Backup stopped"],
    ["fails", "Couldn’t back up. Nothing was saved."],
  ] as const) {
    const at = app({ backUpNow });
    const page = at.backupsPage();
    at.hold();
    const backingUp = page.backUpNow();
    page.dispose();

    at.letThrough();
    await backingUp;

    await vi.waitFor(() => {
      expect(titles(at.shown)).toEqual([title]);
    });
    await settled();
    expect(at.shown).toHaveLength(1);
    at.shown[0]?.action?.run();
    await settled();
    expect(titles(at.shown)).toEqual(
      backUpNow === "fails" ? [title, title] : [title],
    );
  }
});

test("a copy saved after its page was left says where it went", async () => {
  const at = app();
  const copy = at.copy();
  copy.open();
  at.hold();
  const saving = copy.saveCopy();
  copy.dispose();

  at.letThrough();
  await saving;

  await vi.waitFor(() => {
    expect(titles(at.shown)).toEqual(["Saved to Drive › Backups"]);
  });
});

test("a page still open tells its own result, and nothing else tells it again", async () => {
  const at = app();
  const page = at.backupsPage();

  await page.backUpNow();
  await settled();

  expect(titles(at.shown)).toEqual(["Backed up"]);
  expect(at.isListed().works).toEqual([]);
});

test("nothing is told to a page nobody sees, and once it is seen the result is told once", async () => {
  const at = await leftMidRestore();
  at.sight.isSeen = false;

  at.letThrough();
  await at.restoring;
  await settled();
  expect(at.offers).toEqual([]);

  at.sight.isSeen = true;
  at.works.check();
  at.works.check();
  await settled();
  expect(titles(at.offers)).toEqual(["Library restored"]);
});

test("a page still open while hidden keeps its result until it is seen, still showing the work as running", async () => {
  const at = app();
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });
  at.sight.isSeen = false;

  const restoring = flow.confirm();
  await settled();
  const whileHidden = flow.step;
  at.sight.isSeen = true;
  at.works.check();
  await restoring;

  expect(whileHidden).toMatchObject({ kind: "preview", isRestoring: true });
  expect(titles(at.offers)).toEqual(["Library restored"]);
});

test("an open book holds a result back until it is closed, unless something went wrong", async () => {
  const good = app();
  const bad = app({ backUpNow: "full" });
  for (const at of [good, bad]) {
    const page = at.backupsPage();
    at.hold();
    void page.backUpNow();
    page.dispose();
    at.sight.isBookOpen = true;
    at.letThrough();
    await settled();
  }

  expect(good.shown).toEqual([]);
  expect(titles(bad.shown)).toEqual([
    "Couldn’t back up. This phone is out of space.",
  ]);
  good.sight.isBookOpen = false;
  good.works.check();
  await settled();
  expect(titles(good.shown)).toEqual(["Backed up"]);
});

test("a page opened mid-way shows the work as running, then tells how it ended", async () => {
  const at = await leftMidRestore();
  const works = at.reload();
  const flow = at.restoreFlow(works);
  await vi.waitFor(() => {
    expect(flow.toResume).toBeDefined();
  });

  const resuming = flow.resume(flow.toResume as BackupWork);
  const running = flow.step;
  at.letThrough();
  await resuming;
  await settled();

  expect(running).toMatchObject({
    kind: "preview",
    isRestoring: true,
    handle: "sample-1",
  });
  expect(flow.step.kind).toBe("idle");
  expect(titles(at.offers)).toEqual(["Library restored"]);
});

test("Back up now and Save a copy are busy on a page opened mid-way", async () => {
  const at = app();
  const left = at.backupsPage();
  const leftCopy = at.copy();
  leftCopy.open();
  at.hold();
  void left.backUpNow();
  void leftCopy.saveCopy();
  await settled();
  at.work.reach("savingCopy", "saving");
  const works = at.reload();
  const page = at.backupsPage(works);
  const copy = at.copy(works);
  await vi.waitFor(() => {
    expect(works.unattended("backingUp")).toBeDefined();
  });

  const resuming = Promise.all([page.resume(), copy.resume()]);
  const running = [page.isBackingUp, copy.isSaving, copy.isOpen];
  await page.backUpNow();
  left.dispose();
  leftCopy.dispose();
  at.letThrough();
  await resuming;
  await settled();

  expect(running).toEqual([true, true, true]);
  expect([page.isBackingUp, copy.isSaving, copy.isOpen]).toEqual([
    false,
    false,
    false,
  ]);
  expect(titles(at.shown).toSorted()).toEqual([
    "Backed up",
    "Saved to Drive › Backups",
  ]);
});

test("a backup that arrived with no page is kept, silently, for the page that comes back", async () => {
  const at = app();
  const left = at.restoreFlow();
  at.hold();
  const choosing = left.choose({ kind: "file" });
  left.dispose();
  at.letThrough();
  await choosing;
  await settled();
  const flow = at.restoreFlow();

  await flow.resume(flow.toResume as BackupWork);

  expect(at.discarded).toEqual([]);
  expect(at.shown).toEqual([]);
  expect(flow.step).toMatchObject({ kind: "preview", isRestoring: false });
  expect(at.isListed().works).toEqual([]);
});

test("a backup the page let go of is not begun again before the app hears it was taken", async () => {
  const at = app();
  const letEventsOn = at.delayEvents();
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });

  flow.cancel();
  const whileUnheard = flow.toResume;
  letEventsOn();

  expect(at.isListed().works).toEqual([]);
  expect(whileUnheard).toBeUndefined();
  expect(flow.toResume).toBeUndefined();
});

test("a backup let go while nobody saw it arrive asks to be chosen again", async () => {
  const at = app();
  const flow = at.restoreFlow();
  at.sight.isSeen = false;
  const choosing = flow.choose({ kind: "file" });
  await settled();
  at.work.forget("gettingFile");

  at.sight.isSeen = true;
  at.works.check();
  await choosing;

  expect(flow.step.kind).toBe("idle");
  expect(titles(at.shown)).toEqual([
    "Couldn’t restore. Choose the backup again.",
  ]);
});

/** Back up now failed once its page was left, so the app said so. */
async function failedOnceLeft() {
  const at = app();
  at.nextBackup.failure = "crashed";
  const left = at.backupsPage();
  at.hold();
  void left.backUpNow();
  left.dispose();
  at.letThrough();
  await vi.waitFor(() => {
    expect(at.shown).toHaveLength(1);
  });
  at.nextBackup.failure = undefined;
  return { ...at, failure: at.shown[0] as Notice };
}

test("new work takes back the failure the app told of the same work before", async () => {
  const at = await failedOnceLeft();
  const other = at.copy();
  other.open();
  await other.saveCopy();
  const afterOtherWork = at.withdrawn.length;

  await at.backupsPage().backUpNow();

  expect(at.failure.title).toBe("Couldn’t back up. Nothing was saved.");
  expect(afterOtherWork).toBe(0);
  expect(at.withdrawn).toEqual([at.failure]);
  expect(titles(at.shown).at(-1)).toBe("Backed up");
});

test("a restore takes back a failure told of an earlier one, whichever way it was begun", async () => {
  const at = app({ restore: "fails" });
  const left = at.restoreFlow();
  await left.choose({ kind: "file" });
  at.hold();
  void left.confirm();
  left.dispose();
  at.letThrough();
  await vi.waitFor(() => {
    expect(at.shown).toHaveLength(1);
  });

  await at.restoreFlow().choose({ kind: "file" });

  expect(titles(at.withdrawn)).toEqual(["Couldn’t restore. Nothing changed."]);
});

test("a backup tried again from the app's notice is busy on the open page, which tells its end", async () => {
  const at = await failedOnceLeft();
  const page = at.backupsPage();
  at.hold();

  at.failure.action?.run();
  await vi.waitFor(() => {
    expect(at.works.unattended("backingUp")).toBeDefined();
  });
  const resuming = page.resume();
  const wasBusy = page.isBackingUp;
  const readBefore = at.statusReads();
  at.letThrough();
  await resuming;
  await settled();

  expect(wasBusy).toBe(true);
  expect(page.isBackingUp).toBe(false);
  expect(at.statusReads()).toBeGreaterThan(readBefore);
  expect(page.recent.length).toBeGreaterThan(0);
  expect(titles(at.shown).slice(1)).toEqual(["Backed up"]);
});

test("a backup tried again from the app's notice with no page open is told by the app", async () => {
  const at = await failedOnceLeft();

  at.failure.action?.run();
  await settled();

  expect(at.withdrawn).toContain(at.failure);
  expect(titles(at.shown).slice(1)).toEqual(["Backed up"]);
});

test("a file refused after its page was left is told in the usual words", async () => {
  const at = app({ restore: "damaged" });
  const flow = at.restoreFlow();
  at.hold();
  const choosing = flow.choose({ kind: "file" });
  flow.dispose();

  at.letThrough();
  await choosing;

  await vi.waitFor(() => {
    expect(titles(at.shown)).toEqual([
      "This backup is damaged and can’t be read.",
    ]);
  });
});

test("the first launch offers no Undo for a restore the app was closed in", async () => {
  const at = app({ isFirstLaunch: true });

  at.work.leave(
    { kind: "restoring", source: { kind: "file" }, previewed: null },
    {
      kind: "restoreEnded",
      outcome: {
        kind: "restored",
        safetyCopy: {
          id: { place: "homeBackups", file: "copy.omnileaf-backup" },
          digest: "digest",
        },
        foldersToLink: [],
        historyLeftOut: null,
        coversLeftOut: null,
      },
    },
  );
  await settled();

  expect(titles(at.shown)).toEqual(["Library restored"]);
  expect(at.offers).toEqual([]);
});

test.each([
  [
    { kind: "restoring", source: { kind: "file" }, previewed: null },
    "The restore didn’t finish. Nothing changed.",
  ],
  [
    { kind: "undoing", previewed: null },
    "The undo didn’t finish. Nothing changed.",
  ],
] as const)(
  "the app closed while %o says at the next launch that nothing changed",
  async (kind, told) => {
    const at = app();

    at.work.leave(kind, { kind: "notFinished" });
    await settled();

    expect(titles(at.shown)).toEqual([told]);
    expect(at.offers).toEqual([]);
    expect(at.isListed().works).toEqual([]);
  },
);

const SAFETY_COPY = {
  id: { place: "homeBackups", file: "copy.omnileaf-backup" },
  digest: "digest",
} as const;

const RESTORED: BackupWorkOutcome = {
  kind: "restoreEnded",
  outcome: {
    kind: "restored",
    safetyCopy: SAFETY_COPY,
    foldersToLink: [],
    historyLeftOut: null,
    coversLeftOut: null,
  },
};

/** What an open page shows once the work it began ended with its command never answering. */
async function stopped(
  kind: Parameters<FakeBackupWork["stop"]>[0],
  outcome?: BackupWorkOutcome,
) {
  const at = app();
  const page = at.backupsPage();
  const flow = at.restoreFlow();
  const copy = at.copy();
  const beginnings: Partial<Record<typeof kind, () => Promise<void>>> = {
    gettingFile: () => flow.choose({ kind: "file" }),
    restoring: () => flow.confirm(),
    undoing: () => flow.undo(SAFETY_COPY),
    backingUp: () => page.backUpNow(),
    savingCopy: () => copy.saveCopy(),
  };
  if (kind === "restoring") {
    await flow.choose({ kind: "file" });
  }
  copy.open();
  at.hold();
  void beginnings[kind]?.();
  await settled();
  at.work.stop(kind, outcome);
  await settled();
  return {
    isBusy: page.isBackingUp || copy.isSaving || flow.isBusy,
    told: titles([...at.shown, ...at.offers]),
    left: at.isListed().works,
  };
}

test.each([
  ["gettingFile", undefined, ["Couldn’t restore. Nothing changed."]],
  ["restoring", RESTORED, ["Library restored"]],
  [
    "restoring",
    { kind: "restoreEnded", outcome: { kind: "failed" } } as const,
    ["Couldn’t restore. Nothing changed."],
  ],
  [
    "undoing",
    { kind: "undoEnded", outcome: "undone" } as const,
    ["Restore undone"],
  ],
  [
    "undoing",
    { kind: "undoEnded", outcome: "failed" } as const,
    ["Couldn’t undo. Your earlier library is in Recent as Before restoring."],
  ],
  [
    "undoing",
    { kind: "notFinished" } as const,
    ["The undo didn’t finish. Nothing changed."],
  ],
  ["backingUp", undefined, ["Couldn’t back up. Nothing was saved."]],
  ["savingCopy", undefined, ["Couldn’t save the copy."]],
] as const)(
  "an open page whose %s ended with no answer is free again and tells it once",
  async (kind, outcome, told) => {
    expect(await stopped(kind, outcome)).toEqual({
      isBusy: false,
      told,
      left: [],
    });
  },
);

test.each(["restoring", "undoing"] as const)(
  "%s that broke with nothing to tell whether it happened frees its page and claims nothing",
  async (kind) => {
    expect(await stopped(kind)).toEqual({ isBusy: false, told: [], left: [] });
  },
);

test("a restore that broke once its page was left claims nothing", async () => {
  const at = await leftMidRestore();

  at.work.stop("restoring", { kind: "broke" });
  await settled();

  expect(at.shown).toEqual([]);
  expect(at.isListed().works).toEqual([]);
});

test("a restore that did not finish once its page was left says that nothing changed", async () => {
  const at = await leftMidRestore();

  at.work.stop("restoring", { kind: "notFinished" });
  await settled();

  expect(titles(at.shown)).toEqual([
    "The restore didn’t finish. Nothing changed.",
  ]);
  expect(at.isListed().works).toEqual([]);
});

test("a page waits for the restore it began while an earlier one's end is listed", async () => {
  const at = app();
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });
  at.hold();
  const restoring = flow.confirm();
  await settled();

  at.work.leave(
    { kind: "restoring", source: { kind: "file" }, previewed: null },
    { kind: "restoreEnded", outcome: { kind: "failed" } },
  );
  await settled();
  const whileEarlierEnded = flow.step;
  at.letThrough();
  await restoring;

  expect(whileEarlierEnded).toMatchObject({
    kind: "preview",
    isRestoring: true,
  });
  expect(titles(at.offers)).toEqual(["Library restored"]);
  expect(at.isListed().works).toEqual([]);
});

test("a restore settled at launch just before the page's own is listed is not taken for its end", async () => {
  const at = app();
  const attending = at.works.attend("restoring");
  let hasEnded = false;
  void attending
    .ending(new Promise<never>(() => undefined), () => RESTORED)
    .then(() => {
      hasEnded = true;
    });

  at.work.leave(
    { kind: "restoring", source: { kind: "file" }, previewed: null },
    { kind: "restoreEnded", outcome: { kind: "failed" } },
  );
  await settled();

  expect(hasEnded).toBe(false);
  expect(titles(at.shown)).toEqual(["Couldn’t restore. Nothing changed."]);
  expect(at.isListed().works).toEqual([]);
});

test("an Undo from the app's notice waits for its own end while an earlier one's is listed", async () => {
  const at = app();
  const undo = at.restoreFlow(at.works.unheld);
  at.hold();
  const undoing = undo.undo(SAFETY_COPY);
  let hasEnded = false;
  void undoing.then(() => {
    hasEnded = true;
  });
  await settled();

  at.work.leave(
    { kind: "undoing", previewed: null },
    { kind: "undoEnded", outcome: "failed" },
  );
  await settled();
  const endedEarly = hasEnded;
  at.letThrough();
  await undoing;

  expect(endedEarly).toBe(false);
});

test("a restore whose command answers that it was not finished lets its page go and says so", async () => {
  const at = app();
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });
  at.hold();
  const restoring = flow.confirm();
  at.work.stop("restoring", { kind: "notFinished" });
  await restoring;

  expect(flow.step.kind).toBe("idle");
  expect(titles(at.shown)).toEqual([
    "The restore didn’t finish. Nothing changed.",
  ]);
});

test("Try again works once more after a try from the app's notice ended with no answer", async () => {
  const at = await failedOnceLeft();
  at.hold();
  at.failure.action?.run();
  await settled();
  at.work.stop("backingUp");
  at.loseAnswers();
  await settled();

  at.shown.at(-1)?.action?.run();
  await settled();

  expect(titles(at.shown).at(-1)).toBe("Backed up");
});

test("a page opened while a picker's answer was lost is not busy with it", async () => {
  const at = app();
  const left = at.restoreFlow();
  at.hold();
  void left.choose({ kind: "file" });
  left.dispose();
  const leftCopy = at.copy();
  leftCopy.open();
  void leftCopy.saveCopy();
  leftCopy.dispose();
  await settled();
  at.work.reach("savingCopy", "picking");

  const flow = at.restoreFlow();
  const copy = at.copy();
  const whilePicking = [flow.toResume, at.works.unattended("savingCopy")];
  await copy.resume();
  at.work.reach("gettingFile", "gettingFile");

  expect(whilePicking).toEqual([undefined, undefined]);
  expect(copy.isSaving).toBe(false);
  expect(flow.toResume?.kind.kind).toBe("gettingFile");
});

test("a failure told as its page is left offers no try that would do nothing", async () => {
  const at = app({ backUpNow: "fails" });
  const page = at.backupsPage();
  at.taking.meanwhile = () => {
    page.dispose();
  };

  await page.backUpNow();
  await settled();

  expect(titles(at.shown)).toEqual(["Couldn’t back up. Nothing was saved."]);
  expect(at.shown[0]?.action).toBeUndefined();
});

test("a backup let go while a page that took it on was hidden asks to be chosen again", async () => {
  const at = app();
  const left = at.restoreFlow();
  at.hold();
  void left.choose({ kind: "file" });
  left.dispose();
  await settled();
  at.work.reach("gettingFile", "gettingFile");
  const flow = at.restoreFlow();
  const resuming = flow.resume(flow.toResume as BackupWork);
  at.sight.isSeen = false;
  at.letThrough();
  await settled();
  at.work.forget("gettingFile");

  at.sight.isSeen = true;
  at.works.check();
  await resuming;

  expect(flow.step.kind).toBe("idle");
  expect(titles(at.shown)).toEqual([
    "Couldn’t restore. Choose the backup again.",
  ]);
});

test.each([
  [{ kind: "bookOpen" }, ["sample-1"]],
  [{ kind: "safetyCopyNotKept", failure: "outOfSpace" }, ["sample-1"]],
  [{ kind: "failed" }, []],
] as const)(
  "a backup whose restore ended as %o once its page was left is let go of when still held",
  async (outcome, discarded) => {
    const at = await leftMidRestore();

    at.work.stop("restoring", { kind: "restoreEnded", outcome });
    await settled();

    expect(at.shown).toHaveLength(1);
    expect(at.discarded).toEqual(discarded);
  },
);

test("an older backup restored with no page to tell it still says which day it is from", async () => {
  const at = app({ isFirstLaunch: true });

  at.work.leave(
    {
      kind: "restoring",
      source: { kind: "home", olderDay: "2026-10-11" },
      previewed: null,
    },
    RESTORED,
  );
  await settled();

  expect(titles(at.shown)).toEqual([expect.stringContaining("11")]);
  expect(at.shown[0]).toMatchObject({ tone: "warning" });
  expect(at.shown[0]?.mayLapse).toBeUndefined();
  expect(at.offers).toEqual([]);
});

test("a folder chosen for backups is backed up into at once, told once and by whoever is there", async () => {
  const at = app();
  const page = at.backupsPage();
  at.hold();

  await page.chooseFolder();
  const running = at.works.unattended("backingUp");
  const resuming = page.resume();

  expect(running?.stage).toBe("saving");
  expect(page.isBackingUp).toBe(true);
  expect(titles(at.shown)).toEqual([]);
  const readsBefore = at.statusReads();
  at.letThrough();
  await resuming;
  expect(titles(at.shown)).toEqual(["Backed up"]);
  expect(at.statusReads()).toBe(readsBefore + 1);
  await settled();
  expect(at.shown).toHaveLength(1);
});

test("a folder chosen during a backup waits for it, and says so until then", async () => {
  const at = app();
  const page = at.backupsPage();
  at.hold();
  const backingUp = page.backUpNow();
  await settled();
  const waitingBefore = at.works.isChoiceWaiting;

  const choosing = page.chooseFolder();
  await settled();
  const waiting = at.works.isChoiceWaiting;
  at.letThrough();
  await Promise.all([backingUp, choosing]);
  await settled();

  expect([waitingBefore, waiting, at.works.isChoiceWaiting]).toEqual([
    false,
    true,
    false,
  ]);
  expect(titles(at.shown)).toEqual(["Backed up", "Backed up"]);
});

test("a file given up leaves the list, opens nothing and is told to nobody", async () => {
  const at = app();
  const flow = at.restoreFlow();
  at.hold();
  const choosing = flow.choose({ kind: "file" });
  at.work.reach("gettingFile", "gettingFile");
  const [fetch] = at.works.underWay;

  at.works.cancel(fetch?.id ?? 0);
  await choosing;
  at.letThrough();
  await settled();

  expect(fetch?.kind.kind).toBe("gettingFile");
  expect(flow.step.kind).toBe("idle");
  expect(at.works.underWay).toEqual([]);
  expect(at.isListed().works).toEqual([]);
  expect(at.shown).toEqual([]);
});

test("a file given up keeps the backup already previewed", async () => {
  const at = app();
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });
  const before = flow.step;
  at.hold();
  const choosing = flow.choose({ kind: "file" });
  at.work.reach("gettingFile", "gettingFile");

  at.works.cancel(at.works.underWay[0]?.id ?? 0);
  await choosing;

  expect(before.kind).toBe("preview");
  expect(flow.step).toBe(before);
  expect(at.discarded).toEqual([]);
});

test("a file given up as it is checked leaves no preview of the one before, which the core let go of", async () => {
  const at = app();
  const flow = at.restoreFlow();
  await flow.choose({ kind: "file" });
  const before = flow.step;
  at.hold();
  const choosing = flow.choose({ kind: "file" });
  at.work.reach("gettingFile", "gettingFile");
  at.work.reach("gettingFile", "checking");

  at.works.cancel(at.works.underWay[0]?.id ?? 0);
  await choosing;
  await settled();

  expect(before.kind).toBe("preview");
  expect(flow.step.kind).toBe("idle");
  expect(at.shown).toEqual([]);
});
