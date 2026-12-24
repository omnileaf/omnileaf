import { expect, test, vi } from "vitest";

import type {
  AutomaticBackups,
  BackupWork,
  BackupWorkList,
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
import { BackupWorks } from "./backup-work.svelte.ts";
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
        take: (id) => Promise.resolve(work.commands.takeBackupResult(id)),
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
  const restoreFlow = (of = works) =>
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
      },
    },
  );
  await settled();

  expect(titles(at.shown)).toEqual(["Library restored"]);
  expect(at.offers).toEqual([]);
});

test("a restore the app was closed in that changed nothing is taken without a word", async () => {
  const at = app();

  at.work.leave(
    { kind: "restoring", source: { kind: "file" }, previewed: null },
    { kind: "notFinished" },
  );
  await settled();

  expect(at.shown).toEqual([]);
  expect(at.isListed().works).toEqual([]);
});
