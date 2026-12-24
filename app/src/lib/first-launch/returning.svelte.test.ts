import { expect, test, vi } from "vitest";

import {
  type EndedWork,
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "#lib/backups/backup-work.svelte.ts";
import type {
  BackupWork,
  ChosenBackup,
  FoldersToLink,
  HomeBackupChosen,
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
const FOLDER = { name: "Comics", place: "Internal storage" };
const RESTORED: RestoreOutcome = {
  kind: "restored",
  safetyCopy: null,
  foldersToLink: [FOLDER],
  historyLeftOut: null,
};

function chosen(handle: string): ChosenBackup {
  return { kind: "preview", handle, preview: PREVIEW };
}

function home(answer: ChosenBackup): HomeBackupChosen {
  return { madeOn: "2026-10-12", skippedNewer: false, chosen: answer };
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
  const back = vi.fn(() => {
    steps.pop();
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
      step: () => steps.at(-1) ?? first,
      push: (step) => {
        steps.push(step);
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

/** The work of an app loaded again while `kind` was under way, which ends as told. */
function underWay(kind: BackupWork["kind"], ended: Promise<EndedWork>) {
  const work: BackupWork = {
    id: 1,
    kind,
    stage: "restoring",
    beganAtMs: 1,
    fetched: null,
    outcome: null,
  };
  let isFollowed = false;
  return {
    work,
    works: {
      ...UNFOLLOWED_WORK,
      unattended: () => (isFollowed ? undefined : work),
      follow: () => {
        isFollowed = true;
        return { result: () => ended, leave: () => undefined };
      },
    } satisfies PageBackupWork,
  };
}

test("goes on with the restore of a chosen file that was under way as the page was loaded again", async () => {
  const restoring = later<EndedWork>();
  const { work, works } = underWay(
    {
      kind: "restoring",
      source: { kind: "file" },
      previewed: { handle: "file", preview: PREVIEW },
    },
    restoring.promise,
  );
  const { returning, steps } = returningFrom("your-backup", {}, works);

  const resumed = returning.resume();
  const during = {
    heldAt: returning.restoringAt,
    preview: returning.preview,
  };
  restoring.settle({
    ...work,
    outcome: { kind: "restoreEnded", outcome: RESTORED },
  });
  await resumed;

  expect(during).toEqual({ heldAt: "your-backup", preview: PREVIEW });
  expect(returning.isRestored).toBe(true);
  expect(returning.foldersToLink).toEqual([FOLDER]);
  expect(steps).toEqual(["welcome", "home"]);
});

test("restores the newest backup at home that was still being read as the page was loaded again", async () => {
  const reading = later<EndedWork>();
  const { work, works } = underWay(
    { kind: "gettingFile", source: { kind: "home" } },
    reading.promise,
  );
  const restoreBackup = vi.fn(() => Promise.resolve(ok(RESTORED)));
  const { returning, steps } = returningFrom("home", { restoreBackup }, works);

  const resumed = returning.resume();
  const wasRestoringNewest = returning.isRestoringNewest;
  reading.settle({
    ...work,
    outcome: { kind: "chosenAtHome", home: home(chosen("home")) },
  });
  await resumed;

  expect(wasRestoringNewest).toBe(true);
  expect(restoreBackup).toHaveBeenCalledWith("home");
  expect(steps).toEqual(["welcome", "home", "link"]);
});
