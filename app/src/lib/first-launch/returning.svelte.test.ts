import { expect, test, vi } from "vitest";

import {
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "#lib/backups/backup-work.svelte.ts";
import type {
  BackupSource,
  BackupWork,
  BackupWorkOutcome,
  ChosenBackup,
  FoldersToLink,
  HomeBackupChosen,
  OpenedBackup,
  Refusal,
  RestoreOutcome,
  RestorePreview,
} from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";

import { Returning, type ReturningCommands } from "./returning.svelte.ts";
import type { FirstLaunchStep } from "./steps.ts";

const ok = <Data>(data: Data) => ({ status: "ok", data }) as const;

const PREVIEW: RestorePreview = {
  madeAtMs: 1,
  utcOffsetMinutes: 0,
  device: "Sample Phone",
  holds: null,
  newestHistoryAtMs: null,
  readSince: false,
};
const NEWEST_FILE = "omnileaf-2026-10-12-0900.omnileaf-backup";
const FOLDER = { name: "Comics", place: "Internal storage" };
const RESTORED: RestoreOutcome = {
  kind: "restored",
  safetyCopy: null,
  foldersToLink: [FOLDER],
  historyLeftOut: null,
  coversLeftOut: null,
};

function chosen(handle: string): ChosenBackup {
  return { kind: "preview", handle, preview: PREVIEW };
}

function home(answer: ChosenBackup): HomeBackupChosen {
  return {
    file: NEWEST_FILE,
    madeOn: "2026-10-12",
    skippedNewer: false,
    chosen: answer,
  };
}

function later<Value>() {
  let settle: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

function returningFrom(
  first: FirstLaunchStep,
  answers: Partial<ReturningCommands> = {},
  works: PageBackupWork = UNFOLLOWED_WORK,
) {
  const steps: FirstLaunchStep[] = [first];
  const shown: Notice[] = [];
  const withdrawn: Notice[] = [];
  const discarded = vi.fn();
  const stepNow = (): FirstLaunchStep => steps.at(-1) ?? first;
  const back = vi.fn(() => {
    const left = stepNow();
    steps.pop();
    returning.moved(left, stepNow());
    return Promise.resolve();
  });
  const returning = new Returning(
    {
      chooseBackup: () => Promise.resolve(ok(chosen("file"))),
      chooseHomeBackup: () => Promise.resolve(ok(home(chosen("home")))),
      chooseRecentBackup: () => Promise.resolve(ok({ kind: "cancelled" })),
      openSealedBackup: () => Promise.resolve(ok({ kind: "wrongPassword" })),
      discardChosenBackup: (handle) => {
        discarded(handle);
        return Promise.resolve();
      },
      restoreBackup: () => Promise.resolve(ok(RESTORED)),
      undoRestore: () => Promise.resolve(ok("failed")),
      homeBackupMadeOn: () => Promise.resolve(ok("2026-10-12")),
      foldersToLink: () =>
        Promise.resolve(ok({ restored: false, folders: [], putOff: false })),
      ...answers,
    },
    () => ({
      show: (notice) => {
        shown.push(notice);
      },
      withdraw: (notice) => {
        withdrawn.push(notice);
      },
    }),
    {
      step: stepNow,
      push: (step) => {
        const left = stepNow();
        steps.push(step);
        returning.moved(left, step);
        return Promise.resolve();
      },
      restart: (ahead) => {
        steps.splice(0, steps.length, "welcome", ...ahead);
        return Promise.resolve();
      },
      back,
    },
    false,
    works,
  );
  return { returning, steps, shown, withdrawn, discarded };
}

test("previews a chosen file on its own step and restores it into the home folder step", async () => {
  const { returning, steps } = returningFrom("welcome-back");

  await returning.chooseFile();
  expect(steps).toEqual(["welcome-back", "your-backup"]);
  expect(returning.preview).toEqual(PREVIEW);
  await returning.restore();

  expect(steps).toEqual(["welcome", "home"]);
  expect(returning.preview).toBeUndefined();
  expect(returning.isRestored).toBe(true);
  expect(returning.foldersToLink).toEqual([FOLDER]);
});

test("restores the newest backup of the home folder at once and goes on to its folders", async () => {
  const { returning, steps } = returningFrom("home");

  await returning.restoreNewest();

  expect(steps).toEqual(["welcome", "home", "link"]);
  expect(returning.isRestored).toBe(true);
});

test("holds the home folder step while the newest is being read, whatever Back does", async () => {
  const reading = later<HomeBackupChosen>();
  const { returning, steps } = returningFrom("home", {
    chooseHomeBackup: async () => ok(await reading.promise),
  });

  const asked = returning.restoreNewest();
  steps.splice(0, 1, "welcome");
  returning.moved("home", "welcome");
  const heldAt = returning.restoringAt;
  reading.settle(home(chosen("home")));
  await asked;

  expect(heldAt).toBe("home");
  expect(returning.isRestored).toBe(true);
  expect(steps).toEqual(["welcome", "home", "link"]);
});

test("puts the person back on the home folder step when a backup held by Back needs a password", async () => {
  const reading = later<HomeBackupChosen>();
  const { returning, steps } = returningFrom("home", {
    chooseHomeBackup: async () => ok(await reading.promise),
  });

  const asked = returning.restoreNewest();
  steps.splice(0, 1, "welcome");
  reading.settle(home({ kind: "needsPassword", handle: "sealed" }));
  await asked;

  expect(steps).toEqual(["welcome", "home"]);
  expect(returning.flow.step.kind).toBe("password");
  expect(returning.restoringAt).toBeUndefined();
});

test("lets go of a kept backup and its notice when Back left the step during a refused restore", async () => {
  const restoring = later<RestoreOutcome>();
  const { returning, steps, shown, withdrawn, discarded } = returningFrom(
    "welcome-back",
    { restoreBackup: async () => ok(await restoring.promise) },
  );
  await returning.chooseFile();

  const asked = returning.restore();
  steps.pop();
  returning.moved("your-backup", "welcome-back");
  restoring.settle({ kind: "safetyCopyNotKept", failure: "outOfSpace" });
  await asked;

  expect(returning.flow.step.kind).toBe("idle");
  expect(returning.preview).toBeUndefined();
  expect(discarded).toHaveBeenCalledWith("file");
  expect(withdrawn).toEqual(shown);
});

test("lets go of a kept home backup and its notice once another home folder is looked in", async () => {
  const { returning, shown, withdrawn, discarded } = returningFrom("home", {
    restoreBackup: () =>
      Promise.resolve(ok({ kind: "safetyCopyNotKept", failure: "outOfSpace" })),
  });
  await returning.restoreNewest();
  expect(returning.flow.step.kind).toBe("preview");

  await returning.lookInHome();

  expect(returning.flow.step.kind).toBe("idle");
  expect(discarded).toHaveBeenCalledWith("home");
  expect(shown).toHaveLength(1);
  expect(withdrawn).toEqual(shown);
});

test("lets go of the previewed backup once Back leaves it, but not while it restores", async () => {
  const restoring = later<RestoreOutcome>();
  const { returning, steps, discarded } = returningFrom("welcome-back", {
    restoreBackup: async () => ok(await restoring.promise),
  });
  await returning.chooseFile();

  const asked = returning.restore();
  steps.pop();
  returning.moved("your-backup", "welcome-back");
  expect(returning.restoringAt).toBe("your-backup");
  expect(returning.preview).toEqual(PREVIEW);
  restoring.settle(RESTORED);
  await asked;

  expect(discarded).not.toHaveBeenCalled();
  expect(steps).toEqual(["welcome", "home"]);

  steps.splice(0, steps.length, "welcome-back");
  await returning.chooseFile();
  steps.pop();
  returning.moved("your-backup", "welcome-back");
  expect(returning.preview).toBeUndefined();
  expect(discarded).toHaveBeenCalledWith("file");
});

test("a second restore offers no Undo, which would leave a library half set up", async () => {
  const { returning, shown } = returningFrom("welcome-back", {
    restoreBackup: () =>
      Promise.resolve(
        ok({
          ...RESTORED,
          safetyCopy: {
            id: { place: "insideApp", file: "copy.omnileaf-backup" },
            digest: "digest",
          },
        }),
      ),
  });

  await returning.chooseFile();
  await returning.restore();

  expect(shown.map(({ title }) => title)).toEqual(["Library restored"]);
  expect(shown[0]?.action).toBeUndefined();
});

test("shows only the answer about the home folder chosen last", async () => {
  const first = later<string | null>();
  const answers = [first.promise, Promise.resolve(null)];
  const { returning } = returningFrom("home", {
    homeBackupMadeOn: async () => ok((await answers.shift()) ?? null),
  });

  const looked = returning.lookInHome();
  await returning.lookInHome();
  first.settle("2026-10-12");
  await looked;

  expect(returning.homeBackupMadeOn).toBeUndefined();
});

test("a slower reading of the folders never undoes what a restore named", async () => {
  const reading = later<FoldersToLink>();
  const { returning } = returningFrom("welcome-back", {
    foldersToLink: async () => ok(await reading.promise),
  });
  await returning.chooseFile();

  const read = returning.readFolders();
  await returning.restore();
  reading.settle({ restored: false, folders: [], putOff: false });
  await read;

  expect(returning.foldersToLink).toEqual([FOLDER]);
});

test("counts as restoring the newest only when that request was taken", async () => {
  const reading = later<ChosenBackup>();
  const { returning, steps } = returningFrom("welcome-back", {
    chooseBackup: async () => ok(await reading.promise),
  });

  const asked = returning.chooseFile();
  steps.push("home");
  await returning.restoreNewest();
  const whileReadingTheFile = returning.isRestoringNewest;
  reading.settle(chosen("file"));
  await asked;

  expect(whileReadingTheFile).toBe(false);
});

test("says which older backup was restored in a notice that stays until closed", async () => {
  const older = returningFrom("home", {
    chooseHomeBackup: () =>
      Promise.resolve(
        ok({
          ...home(chosen("home")),
          madeOn: "2026-10-11",
          skippedNewer: true,
        }),
      ),
  });
  const newest = returningFrom("home");

  await older.returning.restoreNewest();
  await newest.returning.restoreNewest();

  expect(older.shown.map(({ title }) => title)).toEqual([
    expect.stringMatching(
      /^Library restored from .*11.*2026\. Newer backups couldn’t be read\.$/u,
    ),
  ]);
  expect(older.shown[0]?.tone).toBe("warning");
  expect(older.shown[0]?.mayLapse).toBeUndefined();
  expect(newest.shown.map(({ title, tone }) => [title, tone])).toEqual([
    ["Library restored", "plain"],
  ]);
});

const DAMAGED = "This backup is damaged and can’t be read.";
const NONE_READABLE = "Couldn’t read the backups in this folder.";

/** A home folder with sealed backups of two days, each opening as told once its password is given. */
function sealedAtHome(
  opens: Readonly<Record<string, OpenedBackup>>,
  days: readonly string[] = ["2026-10-12", "2026-10-11"],
) {
  const asked: string[][] = [];
  const chooseHomeBackup: ReturningCommands["chooseHomeBackup"] = (
    unreadable,
  ) => {
    asked.push(unreadable);
    const day = days.find(
      (left) => !unreadable.some((file) => file.includes(left)),
    );
    return Promise.resolve(
      ok(
        day === undefined
          ? {
              file: null,
              madeOn: null,
              skippedNewer: false,
              chosen: { kind: "refused", refusal: "unreadable" },
            }
          : {
              file: `omnileaf-${day}-0900.omnileaf-backup`,
              madeOn: day,
              skippedNewer: unreadable.length > 0,
              chosen: { kind: "needsPassword", handle: day },
            },
      ),
    );
  };
  return {
    asked,
    answers: {
      chooseHomeBackup,
      openSealedBackup: (handle) =>
        Promise.resolve(ok(opens[handle] ?? { kind: "expired" })),
    } satisfies Partial<ReturningCommands>,
  };
}

const refusedOnceOpened = (refusal: Refusal): OpenedBackup => ({
  kind: "refused",
  refusal,
});

test("passes over a backup its password shows damaged and asks for the next one's", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": refusedOnceOpened("damaged"),
    "2026-10-11": { kind: "preview", handle: "2026-10-11", preview: PREVIEW },
  });
  const { returning, steps, shown, withdrawn } = returningFrom("home", answers);

  await returning.restoreNewest();
  await returning.open("sample password");

  expect(asked).toEqual([[], [NEWEST_FILE]]);
  expect(returning.flow.step).toMatchObject({
    kind: "password",
    handle: "2026-10-11",
    problem: undefined,
  });
  expect(returning.homeBackupMadeOn).toBe("2026-10-11");
  expect(shown.map(({ title }) => title)).toEqual([DAMAGED]);
  await returning.open("sample password");
  expect(steps).toEqual(["welcome", "home", "link"]);
  expect(shown.at(-1)?.title).toMatch(/11.*Newer backups couldn’t be read\.$/u);
  expect(withdrawn.map(({ title }) => title)).toEqual([DAMAGED]);
});

test("keeps passing over a damaged backup after the next one's password is cancelled", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": refusedOnceOpened("damaged"),
  });
  const { returning } = returningFrom("home", answers);
  await returning.restoreNewest();
  await returning.open("sample password");

  await returning.cancelPassword();
  const offered = returning.homeBackupMadeOn;
  await returning.restoreNewest();

  expect(offered).toBe("2026-10-11");
  expect(asked).toEqual([[], [NEWEST_FILE], [NEWEST_FILE]]);
});

test("offers a file once every backup at home was shown damaged", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": refusedOnceOpened("damaged"),
    "2026-10-11": refusedOnceOpened("damaged"),
  });
  const { returning, shown, withdrawn } = returningFrom("home", answers);
  await returning.restoreNewest();

  await returning.open("sample password");
  await returning.open("sample password");

  expect(asked).toHaveLength(3);
  expect(asked.at(-1)).toHaveLength(2);
  expect(returning.homeBackupMadeOn).toBeUndefined();
  expect(returning.isRestoringNewest).toBe(false);
  const told = shown.filter((notice) => !withdrawn.includes(notice));
  expect(told.map(({ title }) => title)).toEqual([NONE_READABLE]);
  expect(told[0]?.action?.label).toBe("Choose a file");
});

test("keeps a backup on offer after a wrong password or a cancelled one", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": { kind: "wrongPassword" },
  });
  const { returning, shown } = returningFrom("home", answers);
  await returning.restoreNewest();

  await returning.open("another password");
  const afterWrong = returning.flow.step;
  await returning.cancelPassword();
  await returning.restoreNewest();

  expect(afterWrong).toMatchObject({ kind: "password", problem: "wrong" });
  expect(returning.homeBackupMadeOn).toBe("2026-10-12");
  expect(asked).toEqual([[], []]);
  expect(shown).toEqual([]);
});

test("keeps the file chosen after a password was cancelled as it was tried, whatever that try answers late", async () => {
  const tried = Promise.withResolvers<undefined>();
  const answers: ChosenBackup[] = [
    { kind: "needsPassword", handle: "sealed" },
    chosen("plain"),
  ];
  const { returning, steps, discarded } = returningFrom("welcome-back", {
    chooseBackup: () =>
      Promise.resolve(ok(answers.shift() ?? { kind: "cancelled" })),
    openSealedBackup: async () => {
      await tried.promise;
      return ok({ kind: "expired" });
    },
  });
  await returning.chooseFile();
  const trying = returning.open("sample password");

  await returning.cancelPassword();
  await returning.chooseFile();
  tried.resolve(undefined);
  await trying;

  expect(steps.at(-1)).toBe("your-backup");
  expect(returning.preview).toEqual(PREVIEW);
  expect(returning.flow.step).toMatchObject({
    kind: "preview",
    handle: "plain",
  });
  expect(discarded.mock.calls).toEqual([["sealed"]]);
});

test("keeps a backup that could not be read just now on offer, in its own words", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": refusedOnceOpened("unreadable"),
  });
  const { returning, shown } = returningFrom("home", answers);
  await returning.restoreNewest();

  await returning.open("sample password");
  const offered = returning.homeBackupMadeOn;
  await returning.restoreNewest();

  expect(offered).toBe("2026-10-12");
  expect(asked).toEqual([[], []]);
  expect(shown.map(({ title }) => title)).toEqual([
    "Couldn’t read that backup.",
  ]);
});

test("says to update for a sealed backup from a newer app, and never passes over it", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": refusedOnceOpened("fromNewerApp"),
  });
  const { returning, shown } = returningFrom("home", answers);
  await returning.restoreNewest();

  await returning.open("sample password");

  expect(asked).toEqual([[]]);
  expect(shown.map(({ title }) => title)).toEqual([
    "This backup is from a newer Omnileaf. Update the app, then try again.",
  ]);
  expect(shown[0]?.action?.label).toBe("Choose a file");
});

test("looks at every backup again in another home folder", async () => {
  const { asked, answers } = sealedAtHome({
    "2026-10-12": refusedOnceOpened("damaged"),
  });
  const { returning } = returningFrom("home", answers);
  await returning.restoreNewest();
  await returning.open("sample password");
  await returning.cancelPassword();

  await returning.lookInHome();
  await returning.restoreNewest();

  expect(asked.at(-1)).toEqual([]);
});

test("leaves a chosen file its password shows damaged to the file's own words", async () => {
  const { asked, answers } = sealedAtHome({
    file: refusedOnceOpened("damaged"),
  });
  const { returning, shown } = returningFrom("welcome-back", {
    ...answers,
    chooseBackup: () =>
      Promise.resolve(ok({ kind: "needsPassword", handle: "file" })),
  });
  await returning.chooseFile();

  await returning.open("sample password");

  expect(asked).toEqual([]);
  expect(shown.map(({ title }) => title)).toEqual([DAMAGED]);
});

/** The work of an app loaded again while `kind` was under way, which ends as told. */
function underWay(
  kind: BackupWork["kind"],
  outcome: Promise<BackupWorkOutcome>,
): PageBackupWork {
  const work: BackupWork = {
    id: 1,
    kind,
    stage: "restoring",
    beganAtMs: 1,
    fetched: null,
    outcome: null,
    settledAtLaunch: false,
  };
  let isFollowed = false;
  return {
    ...UNFOLLOWED_WORK,
    unattended: () => (isFollowed ? undefined : work),
    follow: () => {
      isFollowed = true;
      return {
        result: async () => ({ ...work, outcome: await outcome }),
        leave: () => undefined,
      };
    },
  };
}

test("goes on with the restore of a chosen file that was under way as the page was loaded again", async () => {
  const restoring = later<BackupWorkOutcome>();
  const works = underWay(
    {
      kind: "restoring",
      source: { kind: "file" },
      previewed: { handle: "file", preview: PREVIEW },
    },
    restoring.promise,
  );
  const { returning, steps } = returningFrom("welcome", {}, works);

  const resumed = returning.resume();
  const during = {
    heldAt: returning.restoringAt,
    preview: returning.preview,
  };
  restoring.settle({ kind: "restoreEnded", outcome: RESTORED });
  await resumed;

  expect(during).toEqual({ heldAt: "your-backup", preview: PREVIEW });
  expect(returning.isRestored).toBe(true);
  expect(returning.foldersToLink).toEqual([FOLDER]);
  expect(steps).toEqual(["welcome", "home"]);
});

test("restores the newest backup at home that was still being read as the page was loaded again", async () => {
  const reading = later<BackupWorkOutcome>();
  const works = underWay(
    { kind: "gettingFile", source: { kind: "home", olderDay: null } },
    reading.promise,
  );
  const restoreBackup = vi.fn(() => Promise.resolve(ok(RESTORED)));
  const { returning, steps } = returningFrom(
    "welcome",
    { restoreBackup },
    works,
  );

  const resumed = returning.resume();
  const wasRestoringNewest = returning.isRestoringNewest;
  reading.settle({ kind: "chosenAtHome", home: home(chosen("home")) });
  await resumed;

  expect(wasRestoringNewest).toBe(true);
  expect(restoreBackup).toHaveBeenCalledWith("home");
  expect(steps).toEqual(["welcome", "home", "link"]);
});

const FILE = { kind: "file" } as const;
const HOME = { kind: "home", olderDay: null } as const;
const HELD = { handle: "held", preview: PREVIEW };
const NOT_KEPT: RestoreOutcome = {
  kind: "safetyCopyNotKept",
  failure: "outOfSpace",
};

/** What is left of a restore that was under way as the page was loaded again, once it ended. */
async function endedAfterReload(source: BackupSource, outcome: RestoreOutcome) {
  const works = underWay(
    { kind: "restoring", source, previewed: HELD },
    Promise.resolve({ kind: "restoreEnded", outcome }),
  );
  const at = returningFrom("welcome", {}, works);
  await at.returning.resume();
  return {
    ...at,
    standing: at.shown.filter((notice) => !at.withdrawn.includes(notice)),
  };
}

test.each([
  [FILE, ["welcome", "welcome-back"]],
  [HOME, ["welcome", "home"]],
] as const)(
  "a restore from %o that fails after the page was loaded again says so where it can be tried again",
  async (source, steps) => {
    const ended = await endedAfterReload(source, { kind: "failed" });

    expect(ended.standing.map(({ title }) => title)).toEqual([
      "Couldn’t restore. Nothing changed.",
    ]);
    expect(ended.standing[0]?.action).toBeDefined();
    expect(ended.steps).toEqual(steps);
    expect(ended.returning.isRestored).toBe(false);
  },
);

test.each([
  [FILE, ["welcome", "welcome-back", "your-backup"]],
  [HOME, ["welcome", "home"]],
] as const)(
  "a backup from %o refused for now after the page was loaded again is kept for another try",
  async (source, steps) => {
    const ended = await endedAfterReload(source, NOT_KEPT);

    expect(ended.standing).toHaveLength(1);
    expect(ended.discarded).not.toHaveBeenCalled();
    expect(ended.returning.flow.step).toMatchObject({
      kind: "preview",
      handle: "held",
      isRestoring: false,
    });
    expect(ended.steps).toEqual(steps);
  },
);

test("an older backup at home restored after the page was loaded again still says which day it is from", async () => {
  const { standing } = await endedAfterReload(
    { kind: "home", olderDay: "2026-10-11" },
    RESTORED,
  );

  expect(standing.map(({ title }) => title)).toEqual([
    expect.stringContaining("11"),
  ]);
});

test("a file still being fetched as the page was loaded again is shown as if chosen from Welcome back", async () => {
  const works = underWay(
    { kind: "gettingFile", source: FILE },
    Promise.resolve({ kind: "chosen", chosen: chosen("file") }),
  );
  const { returning, steps } = returningFrom("welcome", {}, works);

  await returning.resume();

  expect(returning.preview).toEqual(PREVIEW);
  expect(steps).toEqual(["welcome", "welcome-back", "your-backup"]);
});

test("a restore the app told of itself takes the first launch on to its home folder step", async () => {
  const folders: FoldersToLink = {
    restored: true,
    folders: [FOLDER],
    putOff: false,
  };
  const at = returningFrom("welcome", {
    foldersToLink: () => Promise.resolve(ok(folders)),
  });
  const untold = returningFrom("welcome");

  await at.returning.goOnIfRestored();
  await untold.returning.goOnIfRestored();

  expect(at.returning.isRestored).toBe(true);
  expect(at.returning.foldersToLink).toEqual([FOLDER]);
  expect(at.steps).toEqual(["welcome", "home"]);
  expect(untold.returning.isRestored).toBe(false);
  expect(untold.steps).toEqual(["welcome"]);
});

test("stops looking in the home folder when the look itself breaks", async () => {
  const { returning } = returningFrom("home", {
    homeBackupMadeOn: () => Promise.reject(new Error("no bridge")),
  });

  await expect(returning.lookInHome()).rejects.toThrow("no bridge");

  expect(returning.isLooking).toBe(false);
});
