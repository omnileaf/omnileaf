import type { FakeBackupWork } from "../ipc/fake-backup-work.ts";
import type { SampleBackups } from "./sample-backups.ts";

/** Where backup work stands still for as long as the page is open, or how a run before this one was cut short. */
export const BACKUP_WORK_STANDS = [
  "moving",
  "begun",
  "getting",
  "unsized",
  "checking",
  "another",
  "keepingcopy",
  "restoring",
  "undoing",
  "underway",
  "restorecut",
  "undocut",
] as const;

export type BackupWorkStand = (typeof BACKUP_WORK_STANDS)[number];

type Commands = SampleBackups["commands"];
type Standing = Pick<
  Commands,
  | "backUpNow"
  | "saveBackupCopy"
  | "chooseBackup"
  | "chooseRecentBackup"
  | "chooseHomeBackup"
  | "restoreBackup"
>;

const MEBIBYTE = 1024 * 1024;
const LISTED_BYTES = 50 * MEBIBYTE;
const ARRIVED_BYTES = 21 * MEBIBYTE;

function never(): Promise<never> {
  return new Promise(() => undefined);
}

/** The commands with the work a stand names never answering, told of as far as it says. */
export function standing(
  stand: BackupWorkStand,
  work: () => FakeBackupWork,
  commands: Commands,
): Commands {
  const fetchTo = {
    getting: () => {
      work().arrive(ARRIVED_BYTES, LISTED_BYTES);
    },
    unsized: () => {
      work().reach("gettingFile", "gettingFile");
    },
    checking: () => {
      work().reach("gettingFile", "checking");
    },
  } as const;
  const fetch = (to: keyof typeof fetchTo) => (): Promise<never> => {
    fetchTo[to]();
    return never();
  };
  const writing: Pick<Standing, "backUpNow" | "saveBackupCopy"> = {
    backUpNow: never,
    saveBackupCopy: () => {
      work().reach("savingCopy", "saving");
      return never();
    },
  };
  const restoreAt =
    (stage: "keepingCopy" | "restoring") => (): Promise<never> => {
      work().reach("restoring", stage);
      return never();
    };
  /** Work counts as long only from the end of a picking, so what never leaves it stays as it began. */
  const beginning =
    (kind: "backingUp" | "gettingFile" | "restoring") => (): Promise<never> => {
      work().reach(kind, "picking");
      return never();
    };
  const isUndoing = (): boolean =>
    work()
      .commands.backupWork()
      .works.some(
        ({ kind, outcome }) => kind.kind === "undoing" && outcome === null,
      );
  let choices = 0;
  switch (stand) {
    case "moving":
    case "restorecut":
    case "undocut":
      return commands;
    case "begun":
      return {
        ...commands,
        backUpNow: beginning("backingUp"),
        saveBackupCopy: never,
        chooseHomeBackup: beginning("gettingFile"),
        restoreBackup: beginning("restoring"),
      };
    case "getting":
    case "unsized":
    case "checking":
      return {
        ...commands,
        ...writing,
        chooseBackup: fetch(stand),
        chooseRecentBackup: fetch(stand),
        chooseHomeBackup: fetch(stand),
      };
    case "another":
      return {
        ...commands,
        chooseBackup: () => {
          choices += 1;
          return choices === 1 ? commands.chooseBackup() : fetch("getting")();
        },
      };
    case "keepingcopy":
      return { ...commands, restoreBackup: restoreAt("keepingCopy") };
    case "restoring":
    case "underway":
      return {
        ...commands,
        ...writing,
        restoreBackup: restoreAt("restoring"),
      };
    case "undoing":
      return {
        ...commands,
        restoreBackup: (asked) =>
          isUndoing() ? never() : commands.restoreBackup(asked),
      };
  }
}

/** Lists what a page finds when it opens on a stand: a restore still running, or one the app was closed in. */
export function openOn(
  stand: BackupWorkStand,
  work: FakeBackupWork,
  restore: Commands["restoreBackup"],
): void {
  switch (stand) {
    case "underway":
      void restore("from before this page");
      return;
    case "restorecut":
      work.leave(
        { kind: "restoring", source: { kind: "file" }, previewed: null },
        { kind: "notFinished" },
      );
      return;
    case "undocut":
      work.leave({ kind: "undoing", previewed: null }, { kind: "notFinished" });
      return;
    default:
  }
}
