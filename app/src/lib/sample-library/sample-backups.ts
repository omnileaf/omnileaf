import type {
  AutomaticBackups,
  BackUpNow,
  BackupStatus,
  BackupSettingsChange,
  ChosenBackup,
  FolderToLink,
  OpenedBackup,
  RecentBackup,
  RecentId,
  RestoreOutcome,
  RestorePreview,
  UndoOutcome,
  SavedCopy,
} from "../ipc/bindings.ts";
import type { FakeBackend } from "../ipc/fake-backend.ts";

export const DEFAULT_AUTOMATIC_BACKUPS: AutomaticBackups = {
  on: true,
  every: "day",
  keep: "seven",
};

export const BACKUP_STATES = [
  "none",
  "recent",
  "off",
  "late",
  "failing",
  "unreachable",
  "refused",
  "inside",
  "trimmed",
  "chosen",
  "chosenlost",
  "choicelost",
  "full",
] as const;
export const FOLDER_PICKS = ["chosen", "cancelled", "readonly"] as const;
export const RESTORE_OUTCOMES = [
  "succeeds",
  "fails",
  "password",
  "newer",
  "damaged",
  "notbackup",
  "bookopen",
  "notkept",
  "trimmed",
  "slow",
  "readsince",
] as const;
export const UNDO_OUTCOMES = ["succeeds", "fails", "bookopen"] as const;
export const BACK_UP_NOW_OUTCOMES = [
  "written",
  "stopped",
  "fails",
  "full",
  "slow",
] as const;
export const COPY_OUTCOMES = [
  "saved",
  "unplaced",
  "cancelled",
  "fails",
  "slow",
] as const;

export type BackupState = (typeof BACKUP_STATES)[number];
export type RestoreScenario = (typeof RESTORE_OUTCOMES)[number];
export type UndoScenario = (typeof UNDO_OUTCOMES)[number];
export type BackUpNowScenario = (typeof BACK_UP_NOW_OUTCOMES)[number];
export type CopyScenario = (typeof COPY_OUTCOMES)[number];
export type FolderPick = (typeof FOLDER_PICKS)[number];

/** The password that opens the sample's sealed backup. */
export const SAMPLE_BACKUP_PASSWORD = "sample password";

/** How long a slow sample answer takes, long enough to see what the page shows meanwhile. */
export const SLOW_ANSWER_MS = 3_000;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const LAST_BACKUP_MS = Date.UTC(2026, 11, 20, 14, 2);
/** The day an earlier install made the backup it left in the sample's home folder. */
export const LEFT_IN_HOME_ON = "2026-10-12";
const LEFT_IN_HOME_FILE = `omnileaf-${LEFT_IN_HOME_ON}-0900.omnileaf-backup`;
/** Where the folder chosen for backups alone is in the sample. */
const SAMPLE_BACKUPS_FOLDER = "Internal storage › Documents › Backups";
/** The backups a sample library has made, for the designs to name their own. */
export interface SampleBackupsMade {
  readonly device: string;
  /** When each was made, the newest first, enough for a library whose last one is days old. */
  readonly atMs: readonly number[];
  /** How many Recent lists. */
  readonly listed: number;
  /** When Back up now writes one, and when the copy before a restore is kept. */
  readonly nextAtMs: number;
  readonly beforeRestoreAtMs: number;
  /** Whether something was read on this device after the chosen backup was made. */
  readonly readSince: boolean;
  /** Whether a restore names folders to link even where this device has made the backups, whose folders are linked already. */
  readonly alwaysNamesFolders: boolean;
}

const SAMPLE_BACKUPS_MADE: SampleBackupsMade = {
  device: "Pixel 9 Pro",
  atMs: Array.from(
    { length: 7 },
    (_, older) => LAST_BACKUP_MS - older * DAY_MS,
  ),
  listed: 3,
  nextAtMs: LAST_BACKUP_MS + 2 * HOUR_MS,
  beforeRestoreAtMs: LAST_BACKUP_MS + HOUR_MS,
  readSince: true,
  alwaysNamesFolders: true,
};
const LEFT_OUT_SESSIONS = 1_240;
const LEFT_OUT_COVERS = 12;
const LATE_DAYS = 4;
const LATE_AFTER_DAYS = 3;
/** How many days old the last backup is in the states where it is not today's. */
const DAYS_SINCE_LAST: Partial<Record<BackupState, number>> = {
  late: LATE_DAYS,
  failing: LATE_DAYS,
  full: 1,
};

export function applyBackupSettings(
  current: AutomaticBackups,
  change: BackupSettingsChange,
): AutomaticBackups {
  return {
    on: change.on ?? current.on,
    every: change.every ?? current.every,
    keep: change.keep ?? current.keep,
  };
}

/** Automatic backups as a library that has never backed up reports them. */
export function automaticBackupsWith(settings: AutomaticBackups): BackupStatus {
  return {
    settings,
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
}

/** Automatic backups once a folder is chosen for them, before the next one. */
function inChosenFolder(status: BackupStatus): BackupStatus {
  return {
    ...status,
    destination: "chosenFolder",
    chosenFolder: SAMPLE_BACKUPS_FOLDER,
    folderProblem: null,
    stoppedSinceMs: null,
  };
}

/** Automatic backups as each sample state reports them, with no count while 18+ series are hidden. */
export function sampleBackupStatus(
  state: BackupState,
  settings: AutomaticBackups,
  hidesAdult: boolean,
  { atMs }: Pick<SampleBackupsMade, "atMs"> = SAMPLE_BACKUPS_MADE,
): BackupStatus {
  const status = automaticBackupsWith(settings);
  const madeAt = (daysOld: number): number =>
    atMs[daysOld] ?? LAST_BACKUP_MS - daysOld * DAY_MS;
  const lastBackup = {
    atMs: madeAt(0),
    place: "homeBackups",
    location: null,
  } as const;
  const lastInside = { ...lastBackup, place: "insideApp" } as const;
  switch (state) {
    case "none":
      return status;
    case "recent":
      return { ...status, lastBackup };
    case "off":
      return { ...status, settings: { ...settings, on: false }, lastBackup };
    case "late":
      return {
        ...status,
        lastBackup: {
          ...lastBackup,
          atMs: madeAt(LATE_DAYS),
        },
        late: true,
        stoppedSinceMs: LAST_BACKUP_MS - (LATE_DAYS - LATE_AFTER_DAYS) * DAY_MS,
      };
    case "failing":
      return {
        ...status,
        lastBackup: {
          ...lastBackup,
          atMs: madeAt(LATE_DAYS),
        },
        failure: { atMs: LAST_BACKUP_MS - HOUR_MS, kind: "unwritable" },
        late: true,
        stoppedSinceMs: LAST_BACKUP_MS - LATE_AFTER_DAYS * DAY_MS,
      };
    case "full":
      return {
        ...status,
        lastBackup: { ...lastBackup, atMs: madeAt(1) },
        failure: { atMs: LAST_BACKUP_MS, kind: "outOfSpace" },
      };
    case "unreachable":
    case "refused":
      return {
        ...status,
        lastBackup: lastInside,
        destination: "insideApp",
        folderProblem: {
          kind: state === "refused" ? "cannotHoldBackups" : "unreachable",
          sinceMs: LAST_BACKUP_MS - DAY_MS,
        },
        stoppedSinceMs: LAST_BACKUP_MS - DAY_MS,
      };
    case "inside":
      return {
        ...status,
        lastBackup: lastInside,
        destination: "insideApp",
      };
    case "chosen":
      return {
        ...inChosenFolder(status),
        lastBackup: {
          ...lastBackup,
          place: "chosenFolder",
          location: SAMPLE_BACKUPS_FOLDER,
        },
      };
    case "chosenlost":
      return {
        ...sampleBackupStatus("unreachable", settings, hidesAdult, { atMs }),
        chosenFolder: SAMPLE_BACKUPS_FOLDER,
      };
    case "choicelost":
      return {
        ...sampleBackupStatus("unreachable", settings, hidesAdult, { atMs }),
        folderProblem: {
          kind: "choiceLost",
          sinceMs: LAST_BACKUP_MS - DAY_MS,
        },
      };
    case "trimmed":
      return {
        ...status,
        lastBackup,
        historyLeftOut: {
          sessions: hidesAdult ? null : LEFT_OUT_SESSIONS,
          keptFromMs: LAST_BACKUP_MS - 400 * DAY_MS,
        },
        coversLeftOut: { series: hidesAdult ? null : LEFT_OUT_COVERS },
      };
  }
}

/** The sample's Recent: none before a first backup, else automatic backups in the place backups go and any copies made before a restore. */
export function sampleRecent(
  state: BackupState,
  beforeRestoring: readonly RecentBackup[],
  made: SampleBackupsMade = SAMPLE_BACKUPS_MADE,
): RecentBackup[] {
  if (state === "none") {
    return [...beforeRestoring];
  }
  const place = sampleBackupStatus(
    state,
    DEFAULT_AUTOMATIC_BACKUPS,
    false,
  ).destination;
  const newest = DAYS_SINCE_LAST[state] ?? 0;
  const automatic = made.atMs
    .slice(newest, newest + made.listed)
    .map((atMs): RecentBackup => ({
      id: { place, file: sampleBackupName(atMs) },
      kind: "automatic",
      atMs,
      device: made.device,
    }));
  return [...beforeRestoring, ...automatic];
}

function sampleBackupName(atMs: number, kind = ""): string {
  const at = new Date(atMs);
  const two = (value: number): string => String(value).padStart(2, "0");
  return `omnileaf-${kind}${String(at.getUTCFullYear())}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCDate())}-${two(at.getUTCHours())}${two(at.getUTCMinutes())}.omnileaf-backup`;
}

interface SampleBackupsChoice {
  readonly state: BackupState;
  readonly restore: RestoreScenario;
  readonly undo: UndoScenario;
  readonly backUpNow: BackUpNowScenario;
  readonly copy: CopyScenario;
  readonly folder?: FolderPick;
  readonly hidesAdult: () => boolean;
  /** The home folder holds a backup an earlier install left. */
  readonly leftInHome?: boolean;
  readonly isFirstLaunch?: () => boolean;
  readonly settings?: () => AutomaticBackups;
  readonly restoreCommitted: () => void;
  readonly made?: SampleBackupsMade | undefined;
}

type BackupCommands = Pick<
  FakeBackend,
  | "backUpNow"
  | "saveBackupCopy"
  | "chooseBackup"
  | "chooseRecentBackup"
  | "openSealedBackup"
  | "discardChosenBackup"
  | "restoreBackup"
  | "undoRestore"
  | "homeBackupMadeOn"
  | "chooseHomeBackup"
  | "chooseBackupsFolder"
  | "recentBackups"
  | "foldersToLink"
  | "putOffLinkingFolders"
  | "giveUpLinkingFolder"
>;

const SAVED: SavedCopy = {
  kind: "saved",
  provider: "Drive",
  folder: "Backups",
};

function afterAWhile<Answer>(answer: Answer): Promise<Answer> {
  return new Promise((settle) => {
    setTimeout(() => {
      settle(answer);
    }, SLOW_ANSWER_MS);
  });
}

/** The sample's backup commands, and a way for adding a folder to link the folder asked for, or else the next one a restore named, as picking it would, telling whether one was linked. */
export interface SampleBackups {
  readonly commands: BackupCommands;
  readonly status: (settings: AutomaticBackups) => BackupStatus;
  readonly linkFolder: (asked: FolderToLink | null) => boolean;
}

/** The folders the sample's restored backup names. */
export const SAMPLE_FOLDERS_TO_LINK = [
  { name: "Comics", place: "Internal storage" },
  { name: "Manga", place: "SD card" },
] as const;

/** Answers the Backups screens' commands as each sample scenario asks: the state of backups, how a restore goes and how Undo goes. */
export function sampleBackupCommands(
  choice: SampleBackupsChoice,
): SampleBackups {
  const made = choice.made ?? SAMPLE_BACKUPS_MADE;
  let handle = 0;
  let chosen: {
    readonly handle: string;
    readonly sealed: boolean;
    readonly safety: boolean;
  } | null = null;
  const beforeRestoring: RecentBackup[] = [];
  const manual: RecentBackup[] = [];
  let hasPickedFolder = false;
  const statusNow = (settings: AutomaticBackups): BackupStatus => {
    const status = sampleBackupStatus(
      choice.state,
      settings,
      choice.hidesAdult(),
      made,
    );
    return hasPickedFolder ? inChosenFolder(status) : status;
  };
  let foldersToLink = {
    restored: false,
    folders: [] as { name: string; place: string }[],
    putOff: false,
  };
  const preview = (
    madeAtMs = made.atMs[0] ?? LAST_BACKUP_MS,
  ): RestorePreview => ({
    madeAtMs,
    utcOffsetMinutes: 0,
    device: made.device,
    holds: choice.hidesAdult()
      ? null
      : { books: 1_204, bookmarks: 86, categories: 12, tags: 14 },
    newestHistoryAtMs: LAST_BACKUP_MS - HOUR_MS,
    readSince: made.readSince || choice.restore === "readsince",
  });
  const choose = (safety?: RecentBackup): ChosenBackup => {
    if (safety !== undefined) {
      handle += 1;
      chosen = {
        handle: `sample-${String(handle)}`,
        sealed: false,
        safety: true,
      };
      return {
        kind: "safetyCopy",
        handle: chosen.handle,
        preview: preview(safety.atMs),
      };
    }
    switch (choice.restore) {
      case "newer":
        return { kind: "refused", refusal: "fromNewerApp" };
      case "damaged":
        return { kind: "refused", refusal: "damaged" };
      case "notbackup":
        return { kind: "refused", refusal: "notABackup" };
      case "password":
      case "succeeds":
      case "fails":
      case "bookopen":
      case "notkept":
      case "trimmed":
      case "readsince":
      case "slow": {
        handle += 1;
        const sealed = choice.restore === "password";
        chosen = { handle: `sample-${String(handle)}`, sealed, safety: false };
        return sealed
          ? { kind: "needsPassword", handle: chosen.handle }
          : { kind: "preview", handle: chosen.handle, preview: preview() };
      }
    }
  };
  const isHeld = (asked: string): boolean => chosen?.handle === asked;
  const written = (): BackUpNow => {
    const place = statusNow(DEFAULT_AUTOMATIC_BACKUPS).destination;
    const atMs = made.nextAtMs + manual.length * 60_000;
    manual.unshift({
      id: { place, file: sampleBackupName(atMs) },
      kind: "automatic",
      atMs,
      device: made.device,
    });
    return { kind: "written", place };
  };
  const restore = (asked: string): RestoreOutcome => {
    if (!isHeld(asked) || chosen?.sealed !== false) {
      return { kind: "expired" };
    }
    if (chosen.safety) {
      chosen = null;
      const outcome = undo();
      return { kind: outcome };
    }
    if (choice.restore === "bookopen") {
      return { kind: "bookOpen" };
    }
    if (choice.restore === "notkept") {
      return { kind: "safetyCopyNotKept", failure: "outOfSpace" };
    }
    chosen = null;
    if (choice.restore === "fails") {
      return { kind: "failed" };
    }
    foldersToLink = {
      restored: true,
      folders:
        made.alwaysNamesFolders || choice.state === "none"
          ? SAMPLE_FOLDERS_TO_LINK.map((folder) => ({ ...folder }))
          : [],
      putOff: false,
    };
    choice.restoreCommitted();
    if (choice.isFirstLaunch?.() === true) {
      return {
        kind: "restored",
        safetyCopy: null,
        foldersToLink: foldersToLink.folders,
        historyLeftOut: null,
        coversLeftOut: null,
      };
    }
    const madeAt = made.beforeRestoreAtMs;
    const safetyCopy: RecentId = {
      place: "homeBackups",
      file: sampleBackupName(madeAt, "before-restore-"),
    };
    beforeRestoring.unshift({
      id: safetyCopy,
      kind: "beforeRestoring",
      atMs: madeAt,
      device: made.device,
    });
    return {
      kind: "restored",
      safetyCopy: { id: safetyCopy, digest: safetyCopy.file },
      foldersToLink: foldersToLink.folders,
      historyLeftOut:
        choice.restore === "trimmed"
          ? {
              sessions: choice.hidesAdult() ? null : LEFT_OUT_SESSIONS,
              keptFromMs: LAST_BACKUP_MS - 400 * DAY_MS,
            }
          : null,
      coversLeftOut:
        choice.restore === "trimmed"
          ? { series: choice.hidesAdult() ? null : LEFT_OUT_COVERS }
          : null,
    };
  };
  const undo = (): UndoOutcome => {
    if (choice.undo === "fails") {
      return "failed";
    }
    if (choice.undo === "bookopen") {
      return "bookOpen";
    }
    foldersToLink = { restored: false, folders: [], putOff: false };
    choice.restoreCommitted();
    return "undone";
  };
  const dropFolderToLink = (dropped: FolderToLink | undefined): boolean => {
    const at = foldersToLink.folders.findIndex(
      ({ name, place }) => name === dropped?.name && place === dropped.place,
    );
    foldersToLink = {
      ...foldersToLink,
      folders: foldersToLink.folders.filter((_, index) => index !== at),
    };
    return at >= 0;
  };
  const commands: BackupCommands = {
    backUpNow: () => {
      switch (choice.backUpNow) {
        case "fails":
          return { kind: "failed", failure: "unwritable" };
        case "full":
          return { kind: "failed", failure: "outOfSpace" };
        case "stopped":
          return { kind: "stopped" };
        case "written":
          return written();
        case "slow":
          return afterAWhile(null).then(written);
      }
    },
    saveBackupCopy: (password) => {
      if (password !== null && /^\p{White_Space}*$/u.test(password)) {
        return { kind: "failed", failure: "passwordEmpty" };
      }
      switch (choice.copy) {
        case "cancelled":
          return { kind: "cancelled" };
        case "fails":
          return { kind: "failed", failure: "unwritable" };
        case "saved":
          return SAVED;
        case "unplaced":
          return { ...SAVED, provider: null, folder: null };
        case "slow":
          return afterAWhile(SAVED);
      }
    },
    chooseBackup: () => choose(),
    chooseRecentBackup: (id) =>
      choose(
        beforeRestoring.find(
          ({ id: kept }) => kept.place === id.place && kept.file === id.file,
        ),
      ),
    openSealedBackup: (asked, password): OpenedBackup => {
      if (!isHeld(asked) || chosen === null) {
        return { kind: "expired" };
      }
      if (password === "") {
        return { kind: "passwordEmpty" };
      }
      if (password !== SAMPLE_BACKUP_PASSWORD) {
        return { kind: "wrongPassword" };
      }
      chosen = { ...chosen, sealed: false };
      return { kind: "preview", handle: asked, preview: preview() };
    },
    discardChosenBackup: (asked) => {
      if (isHeld(asked)) {
        chosen = null;
      }
    },
    restoreBackup: (asked) =>
      choice.restore === "slow" ? afterAWhile(restore(asked)) : restore(asked),
    undoRestore: ({ id, digest }) =>
      beforeRestoring.some(
        ({ id: kept }) =>
          kept.place === id.place &&
          kept.file === id.file &&
          kept.file === digest,
      )
        ? undo()
        : "failed",
    homeBackupMadeOn: () =>
      choice.leftInHome === true ? LEFT_IN_HOME_ON : null,
    chooseHomeBackup: (unreadable) =>
      choice.leftInHome === true && !unreadable.includes(LEFT_IN_HOME_FILE)
        ? {
            file: LEFT_IN_HOME_FILE,
            madeOn: LEFT_IN_HOME_ON,
            skippedNewer: false,
            chosen: choose(),
          }
        : {
            file: null,
            madeOn: null,
            skippedNewer: false,
            chosen: { kind: "refused", refusal: "unreadable" },
          },
    chooseBackupsFolder: () => {
      switch (choice.folder ?? "chosen") {
        case "cancelled":
          return "cancelled";
        case "readonly":
          return "readOnly";
        case "chosen":
          hasPickedFolder = true;
          manual.length = 0;
          return "chosen";
      }
    },
    recentBackups: () => [
      ...manual,
      ...sampleRecent(
        hasPickedFolder ? "none" : choice.state,
        beforeRestoring,
        made,
      ),
    ],
    foldersToLink: () => foldersToLink,
    putOffLinkingFolders: () => {
      foldersToLink = { ...foldersToLink, putOff: true };
      return null;
    },
    giveUpLinkingFolder: (folder) => {
      dropFolderToLink(folder);
      return null;
    },
  };
  return {
    commands,
    status: (settings) => {
      const status = statusNow(settings);
      const latest = manual[0];
      return latest === undefined
        ? status
        : {
            ...status,
            lastBackup: {
              atMs: latest.atMs,
              place: latest.id.place,
              location: status.chosenFolder,
            },
            failure: null,
            late: false,
            stoppedSinceMs: status.folderProblem?.sinceMs ?? null,
          };
    },
    linkFolder: (asked) => dropFolderToLink(asked ?? foldersToLink.folders[0]),
  };
}
