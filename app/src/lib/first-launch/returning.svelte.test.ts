import { expect, test, vi } from "vitest";

import type {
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
) {
  const steps: FirstLaunchStep[] = [first];
  const shown: Notice[] = [];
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
      withdraw: () => undefined,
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
  );
  return { returning, steps, shown, discarded };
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

test("never restores a home backup read only after the person left the step", async () => {
  const reading = later<ChosenBackup>();
  const restoreBackup = vi.fn(() => Promise.resolve(ok(RESTORED)));
  const { returning, steps, discarded } = returningFrom("home", {
    chooseHomeBackup: async () => ok(home(await reading.promise)),
    restoreBackup,
  });

  const asked = returning.restoreNewest();
  steps.splice(0, 1, "welcome");
  reading.settle(chosen("home"));
  await asked;

  expect(restoreBackup).not.toHaveBeenCalled();
  expect(discarded).toHaveBeenCalledWith("home");
  expect(steps).toEqual(["welcome"]);
  expect(returning.isRestored).toBe(false);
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
