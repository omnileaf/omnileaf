import { expect, test } from "vitest";

import type { IpcError, MissingFolder, StorageUse } from "#lib/ipc/bindings.ts";

import { NeedsAttention } from "./needs-attention.svelte";

const COMICS = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-000000000002",
    kind: "linked",
    name: "Comics",
    location: "/media/Comics",
    isAvailable: false,
  },
  problem: { kind: "missing" },
  hiddenSeries: 41,
  isShownAnyway: false,
} as MissingFolder;

const UNREADABLE: IpcError = {
  code: "internal",
  message: "the library couldn't be read",
};

function gathering(missing: MissingFolder[]): NeedsAttention {
  return new NeedsAttention(
    {
      missingFolders: () => Promise.resolve({ status: "ok", data: missing }),
      storageUse: () => undefined,
    },
    () => undefined,
  );
}

test("needs nothing until it has gathered", () => {
  const attention = gathering([COMICS]);

  expect(attention.problems).toEqual([]);
});

test("lists each missing folder as a problem", async () => {
  const attention = gathering([COMICS]);

  await attention.gather();

  expect(attention.problems).toEqual([
    { kind: "missingFolder", missing: COMICS },
  ]);
});

test("lists a missing folder whose series are shown anyway, since it's still missing", async () => {
  const shown = { ...COMICS, isShownAnyway: true };
  const attention = gathering([shown]);

  await attention.gather();

  expect(attention.problems).toEqual([
    { kind: "missingFolder", missing: shown },
  ]);
});

test("lets a problem go once gathering no longer finds it", async () => {
  let missing = [COMICS];
  const attention = new NeedsAttention(
    {
      missingFolders: () => Promise.resolve({ status: "ok", data: missing }),
      storageUse: () => undefined,
    },
    () => undefined,
  );
  await attention.gather();

  missing = [];
  await attention.gather();

  expect(attention.problems).toEqual([]);
});

test("keeps what it had and reports the error when the folders can't be read", async () => {
  let fails = false;
  const reported: IpcError[] = [];
  const attention = new NeedsAttention(
    {
      missingFolders: () =>
        Promise.resolve(
          fails
            ? { status: "error", error: UNREADABLE }
            : { status: "ok", data: [COMICS] },
        ),
      storageUse: () => undefined,
    },
    (error) => {
      reported.push(error);
    },
  );
  await attention.gather();

  fails = true;
  await attention.gather();

  expect([attention.problems, reported]).toEqual([
    [{ kind: "missingFolder", missing: COMICS }],
    [UNREADABLE],
  ]);
});

type FoldersAnswer = Awaited<
  ReturnType<ConstructorParameters<typeof NeedsAttention>[0]["missingFolders"]>
>;

function gatheringWhenAnswered() {
  const answers: PromiseWithResolvers<FoldersAnswer>[] = [];
  const reported: IpcError[] = [];
  const attention = new NeedsAttention(
    {
      missingFolders: () => {
        const answer = Promise.withResolvers<FoldersAnswer>();
        answers.push(answer);
        return answer.promise;
      },
      storageUse: () => undefined,
    },
    (error) => {
      reported.push(error);
    },
  );
  return { attention, answers, reported };
}

test("keeps to the newer answer when an older one comes after it", async () => {
  const { attention, answers, reported } = gatheringWhenAnswered();
  const older = attention.gather();
  const middle = attention.gather();
  const newer = attention.gather();

  answers[2]?.resolve({ status: "ok", data: [] });
  await newer;
  answers[0]?.resolve({ status: "ok", data: [COMICS] });
  answers[1]?.resolve({ status: "error", error: UNREADABLE });
  await Promise.all([older, middle]);

  expect([attention.problems, reported]).toEqual([[], []]);
});

test("shows an older answer while a newer one is on its way, then the newer", async () => {
  const { attention, answers } = gatheringWhenAnswered();
  const older = attention.gather();
  const newer = attention.gather();

  answers[0]?.resolve({ status: "ok", data: [COMICS] });
  await older;
  const whileNewerRuns = attention.problems;
  answers[1]?.resolve({ status: "ok", data: [] });
  await newer;

  expect([whileNewerRuns, attention.problems]).toEqual([
    [{ kind: "missingFolder", missing: COMICS }],
    [],
  ]);
});

test("shows an older answer that comes after a newer read failed", async () => {
  const { attention, answers, reported } = gatheringWhenAnswered();
  const older = attention.gather();
  const newer = attention.gather();

  answers[1]?.resolve({ status: "error", error: UNREADABLE });
  await newer;
  answers[0]?.resolve({ status: "ok", data: [COMICS] });
  await older;

  expect([attention.problems, reported]).toEqual([
    [{ kind: "missingFolder", missing: COMICS }],
    [UNREADABLE],
  ]);
});

const STOPPED = {
  attention: { kind: "folder", problem: "unreachable" },
  place: "Omnileaf › Backups",
} as const;

test("keeps the newest word on backups when only an older read tells of the folders", async () => {
  const answers: PromiseWithResolvers<FoldersAnswer>[] = [];
  const backups = [undefined, STOPPED];
  const attention = new NeedsAttention(
    {
      missingFolders: () => {
        const answer = Promise.withResolvers<FoldersAnswer>();
        answers.push(answer);
        return answer.promise;
      },
      storageUse: () => undefined,
      backupsStopped: () => Promise.resolve(backups.shift()),
    },
    () => undefined,
  );
  const older = attention.gather();
  const newer = attention.gather();

  answers[1]?.resolve({ status: "error", error: UNREADABLE });
  await newer;
  answers[0]?.resolve({ status: "ok", data: [COMICS] });
  await older;

  expect(attention.problems).toEqual([
    { kind: "missingFolder", missing: COMICS },
    { kind: "backupsStopped", stopped: STOPPED },
  ]);
});

test("drops an answer that comes once it has stopped, and one asked for since", async () => {
  const { attention, answers, reported } = gatheringWhenAnswered();
  const before = attention.gather();
  attention.stop();
  const since = attention.gather();

  answers[0]?.resolve({ status: "ok", data: [COMICS] });
  answers[1]?.resolve({ status: "error", error: UNREADABLE });
  await Promise.all([before, since]);

  expect([attention.problems, reported]).toEqual([[], []]);
});

test("refreshes what shows the same folders along with itself, until that has gone", async () => {
  const attention = gathering([COMICS]);
  let refreshes = 0;
  const leave = attention.refreshAlong(() => {
    refreshes += 1;
    return Promise.resolve();
  });

  await attention.refresh();
  leave();
  await attention.refresh();

  expect([refreshes, attention.problems.length]).toEqual([1, 1]);
});

const LOW: StorageUse = {
  omnileafBytes: 1_440_000_000,
  cachedPagesBytes: 1_200_000_000,
  coversBytes: 210_000_000,
  freeBytes: 1_100_000_000,
  totalBytes: 128_000_000_000,
  isLow: true,
};

test("lists running low on space after the missing folders", async () => {
  const attention = new NeedsAttention(
    {
      missingFolders: () => Promise.resolve({ status: "ok", data: [COMICS] }),
      storageUse: () => LOW,
    },
    () => undefined,
  );

  await attention.gather();

  expect(attention.problems).toEqual([
    { kind: "missingFolder", missing: COMICS },
    { kind: "lowSpace", freeBytes: 1_100_000_000 },
  ]);
});

test("leaves space out while there's room", () => {
  const attention = new NeedsAttention(
    {
      missingFolders: () => Promise.resolve({ status: "ok", data: [] }),
      storageUse: () => ({ ...LOW, isLow: false }),
    },
    () => undefined,
  );

  expect(attention.problems).toEqual([]);
});

test("starts with its sheet closed, opens it on asking and closes it again", () => {
  const attention = gathering([COMICS]);

  const shown = [attention.isShown];
  attention.show();
  shown.push(attention.isShown);
  attention.hide();
  shown.push(attention.isShown);

  expect(shown).toEqual([false, true, false]);
});

test("asks for attention once backups have stopped, after the problems before it", async () => {
  const attention = new NeedsAttention(
    {
      missingFolders: () => Promise.resolve({ status: "ok", data: [COMICS] }),
      storageUse: () => undefined,
      backupsStopped: () => Promise.resolve(STOPPED),
    },
    () => undefined,
  );

  await attention.gather();

  expect(attention.problems).toEqual([
    { kind: "missingFolder", missing: COMICS },
    { kind: "backupsStopped", stopped: STOPPED },
  ]);
});
