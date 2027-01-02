import { expect, test } from "vitest";

import { FakeBackupWork } from "./fake-backup-work.ts";

type Tracked = ReturnType<FakeBackupWork["tracking"]>;
type Stage = ReturnType<
  FakeBackupWork["commands"]["backupWork"]
>["works"][number]["stage"];

function unexpected(): never {
  throw new Error("this test asks for no such work");
}

const NOTHING: Tracked = {
  backUpNow: unexpected,
  saveBackupCopy: unexpected,
  chooseBackup: unexpected,
  chooseRecentBackup: unexpected,
  chooseHomeBackup: unexpected,
  openSealedBackup: unexpected,
  restoreBackup: unexpected,
  undoRestore: unexpected,
  chooseBackupsFolder: unexpected,
};

const waiting = <Answer>(): Promise<Answer> =>
  new Promise<Answer>(() => undefined);

test.each([
  ["a file somebody chose", "chooseBackup", true],
  ["a backup from Recent", "chooseRecentBackup", true],
  ["the newest at home", "chooseHomeBackup", false],
] as const)(
  "answers a cancel of %s as the core does",
  (_, command, isTaken) => {
    const work = new FakeBackupWork();
    const commands = work.tracking({ ...NOTHING, [command]: waiting });
    const begin = {
      chooseBackup: () => commands.chooseBackup(),
      chooseRecentBackup: () =>
        commands.chooseRecentBackup({ place: "homeBackups", file: "one" }),
      chooseHomeBackup: () => commands.chooseHomeBackup([]),
    }[command];

    void begin();
    work.reach("gettingFile", "gettingFile");

    expect(work.commands.cancelBackupFetch(1)).toBe(isTaken);
  },
);

test("a file being checked can still be given up, as in the core", async () => {
  const work = new FakeBackupWork();
  const { chooseBackup } = work.tracking({ ...NOTHING, chooseBackup: waiting });
  const chosen = chooseBackup();
  work.reach("gettingFile", "checking");

  const wasTaken = work.commands.cancelBackupFetch(1);

  expect(wasTaken).toBe(true);
  expect(await chosen).toEqual({ kind: "givenUp" });
  expect(work.commands.backupWork().works).toEqual([]);
});

test.each([
  ["saved", ["saving", "picking", "saving", "saving"]],
  ["cancelled", ["saving", "picking"]],
] as const)(
  "a copy that is %s goes through its picker as the core's does",
  async (kind, stages) => {
    const told: Stage[] = [];
    const work = new FakeBackupWork(({ works }) => {
      told.push(...works.map(({ stage }) => stage));
    });
    const { saveBackupCopy } = work.tracking({
      ...NOTHING,
      saveBackupCopy: () =>
        kind === "saved" ? { kind, provider: null, folder: null } : { kind },
    });

    await saveBackupCopy(null);

    expect(told).toEqual(stages);
  },
);

test("work begins again when its picker closes, as in the core", () => {
  let now = 1;
  const work = new FakeBackupWork(undefined, () => now);
  const { chooseBackup } = work.tracking({ ...NOTHING, chooseBackup: waiting });
  const began = () => work.commands.backupWork().works[0]?.beganAtMs;

  void chooseBackup();
  now = 60_000;
  work.arrive(1, null);
  const oncePicked = began();
  now = 70_000;
  work.reach("gettingFile", "checking");

  expect([oncePicked, began()]).toEqual([60_000, 60_000]);
});

test("bytes told once the file is checked change nothing, as in the core", () => {
  const work = new FakeBackupWork();
  const { chooseBackup } = work.tracking({ ...NOTHING, chooseBackup: waiting });
  void chooseBackup();
  work.arrive(1, null);
  work.reach("gettingFile", "checking");
  const checked = work.commands.backupWork().works;

  work.arrive(2, null);

  expect(work.commands.backupWork().works).toEqual(checked);
});
