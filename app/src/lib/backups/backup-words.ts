import type {
  BackupHolds,
  BackupStatus,
  CopyFailure,
  Every,
  FolderProblemKind,
  CoversLeftOutShown,
  HistoryLeftOutShown,
  Keep,
  RecentBackup,
  Refusal,
  RestorePreview,
} from "#lib/ipc/bindings.ts";
import { phoneOrTablet } from "#lib/page/this-device.svelte.ts";
import { m } from "#lib/paraglide/messages.js";
import { placeStandIn } from "#lib/screenshot-mode/stand-ins.ts";

import {
  backupWhen,
  type Clock,
  daysBefore,
  lastBackupSummary,
  longDate,
  madeOn,
} from "./backup-dates.ts";

const DAYS_BEFORE_ATTENTION = 3;

export const EVERY_CHOICES: readonly Every[] = [
  "sixHours",
  "twelveHours",
  "day",
  "week",
];

export const KEEP_CHOICES: readonly Keep[] = [
  "three",
  "seven",
  "fourteen",
  "thirty",
];

const EVERY_NAMES = {
  sixHours: m.backups_every_six_hours,
  twelveHours: m.backups_every_twelve_hours,
  day: m.backups_every_day,
  week: m.backups_every_week,
} satisfies Record<Every, () => string>;

const KEPT_COUNTS = {
  three: 3,
  seven: 7,
  fourteen: 14,
  thirty: 30,
} satisfies Record<Keep, number>;

export function everyName(every: Every): string {
  return EVERY_NAMES[every]();
}

export function keepName(keep: Keep): string {
  return m.backups_keep_last({ count: KEPT_COUNTS[keep] });
}

/** The folder backups are meant for, by name: the one chosen for them alone, or else the home folder's Backups folder. */
export function backupsPlace(
  { chosenFolder }: Pick<BackupStatus, "chosenFolder">,
  home: string,
): string {
  return chosenFolder ?? m.backups_home_place({ home });
}

export function shownPlace(place: string, usesStandIns: boolean): string {
  return usesStandIns ? placeStandIn(place) : place;
}

export interface BackupsSummary {
  readonly text: string;
  readonly isStopped: boolean;
}

export type BackupsAttention =
  | { readonly kind: "folder"; readonly problem: FolderProblemKind }
  | { readonly kind: "missed"; readonly days: number | null };

/** Backups that are on and have failed, found no folder or run late for three days in a row ask for attention, and only then say they stopped. */
export function backupsAttention(
  status: BackupStatus,
  now: number,
): BackupsAttention | undefined {
  const { settings, stoppedSinceMs, folderProblem, lastBackup } = status;
  if (
    !settings.on ||
    stoppedSinceMs === null ||
    daysBefore(stoppedSinceMs, now) < DAYS_BEFORE_ATTENTION
  ) {
    return undefined;
  }
  if (folderProblem !== null) {
    return { kind: "folder", problem: folderProblem.kind };
  }
  return {
    kind: "missed",
    days: lastBackup === null ? null : daysBefore(lastBackup.atMs, now),
  };
}

export function backupsSummary(
  status: BackupStatus,
  clock: Clock,
): BackupsSummary {
  if (!status.settings.on) {
    return { text: m.backups_summary_off(), isStopped: false };
  }
  if (backupsAttention(status, clock.now) !== undefined) {
    return { text: m.backups_stopped(), isStopped: true };
  }
  return status.lastBackup === null
    ? { text: m.backups_summary_none(), isStopped: false }
    : {
        text: lastBackupSummary(status.lastBackup.atMs, clock),
        isStopped: false,
      };
}

export type Tone = "plain" | "warning" | "danger";

export type LineAction = "chooseFolderAgain" | "chooseFolder";

export interface StatusWords {
  readonly value: string;
  readonly valueTone: Tone;
  readonly line: string;
  readonly lineTone: Tone;
  readonly lineAction: LineAction | undefined;
  readonly isLate: boolean;
  readonly leftOut: readonly string[];
}

export function leftOutWords(left: HistoryLeftOutShown): string {
  if (left.keptFromMs === null) {
    return m.backups_left_out_oldest();
  }
  const date = longDate(left.keptFromMs);
  return left.sessions === null
    ? m.backups_left_out_before({ date })
    : m.backups_left_out_sessions_before({ count: left.sessions, date });
}

export function coversLeftOutWords(left: CoversLeftOutShown): string {
  return left.series === null
    ? m.backups_left_out_some_covers()
    : m.backups_left_out_covers({ count: left.series });
}

/** What Undo of a restore can't bring back, as its safety copy had no room for it. */
export function undoLosesWords(left: {
  readonly historyLeftOut: HistoryLeftOutShown | null;
  readonly coversLeftOut: CoversLeftOutShown | null;
}): string | undefined {
  const { historyLeftOut, coversLeftOut } = left;
  const words = [
    ...(historyLeftOut === null
      ? []
      : [
          historyLeftOut.keptFromMs === null
            ? m.backups_undo_loses_oldest()
            : m.backups_undo_loses_before({
                date: longDate(historyLeftOut.keptFromMs),
              }),
        ]),
    ...(coversLeftOut === null ? [] : [m.backups_undo_loses_covers()]),
  ];
  return words.length === 0 ? undefined : words.join(" ");
}

/** The status as it may be told while counts are hidden. */
export function withoutCounts(status: BackupStatus): BackupStatus {
  const { historyLeftOut, coversLeftOut } = status;
  return {
    ...status,
    historyLeftOut: historyLeftOut && { ...historyLeftOut, sessions: null },
    coversLeftOut: coversLeftOut && { series: null },
  };
}

export function goesInsideApp(status: BackupStatus): boolean {
  return status.destination === "insideApp";
}

/** Whether the last backup is still erased with the app, although the next one goes to a folder. */
export function leavesLastInsideApp(status: BackupStatus): boolean {
  return !goesInsideApp(status) && status.lastBackup?.place === "insideApp";
}

/** Where the last backup is, or where the first one goes, which a folder chosen since says nothing of. */
export function lastBackupPlace(status: BackupStatus, home: string): string {
  switch (status.lastBackup?.place ?? status.destination) {
    case "insideApp":
      return m.backups_inside_app();
    case "homeBackups":
      return m.backups_home_place({ home });
    case "chosenFolder":
      return status.lastBackup?.location ?? backupsPlace(status, home);
  }
}

/** The folder backups are meant for and where the last one is, as the page shows them. */
export interface BackupPlaces {
  readonly folder: string;
  readonly lastBackup: string;
}

export function shownPlaces(
  status: BackupStatus,
  home: string,
  usesStandIns: boolean,
): BackupPlaces {
  const isLastInside =
    (status.lastBackup?.place ?? status.destination) === "insideApp";
  return {
    folder: shownPlace(backupsPlace(status, home), usesStandIns),
    lastBackup: shownPlace(
      lastBackupPlace(status, home),
      usesStandIns && !isLastInside,
    ),
  };
}

export function statusWords(
  status: BackupStatus,
  places: BackupPlaces,
  clock: Clock,
): StatusWords {
  const { lastBackup, failure, folderProblem, late } = status;
  const isLate =
    status.settings.on &&
    late &&
    lastBackup !== null &&
    failure === null &&
    folderProblem === null;
  const value =
    lastBackup === null
      ? m.backups_none_yet()
      : isLate && daysBefore(lastBackup.atMs, clock.now) > 0
        ? m.backups_days_ago({ count: daysBefore(lastBackup.atMs, clock.now) })
        : backupWhen(lastBackup.atMs, clock);
  const leftOut = [
    ...(status.historyLeftOut === null
      ? []
      : [leftOutWords(status.historyLeftOut)]),
    ...(status.coversLeftOut === null
      ? []
      : [coversLeftOutWords(status.coversLeftOut)]),
  ];
  const words = {
    value,
    valueTone: isLate ? "warning" : "plain",
    isLate,
    leftOut,
  } as const;
  if (folderProblem !== null) {
    return {
      ...words,
      line:
        folderProblem.kind === "choiceLost"
          ? m.backups_choice_lost()
          : m.backups_couldnt_save_to({ place: places.folder }),
      lineTone: "danger",
      lineAction:
        folderProblem.kind === "cannotHoldBackups"
          ? "chooseFolder"
          : "chooseFolderAgain",
    };
  }
  if (failure !== null) {
    return {
      ...words,
      line:
        failure.kind === "outOfSpace"
          ? outOfSpaceWords()
          : m.backups_failed_on({ when: backupWhen(failure.atMs, clock) }),
      lineTone: "danger",
      lineAction: undefined,
    };
  }
  return {
    ...words,
    line: places.lastBackup,
    lineTone: "plain",
    lineAction: undefined,
  };
}

export function recentTitle(backup: RecentBackup, clock: Clock): string {
  return backupWhen(backup.atMs, clock);
}

export function recentDetail(backup: RecentBackup): string {
  return backup.kind === "beforeRestoring"
    ? m.backups_before_restoring()
    : backup.device;
}

/** When and on which device a backup was made, as far as it says, with the device left out under Screenshot mode. */
export function madeWords(
  { madeAtMs, device }: Pick<RestorePreview, "madeAtMs" | "device">,
  hourCycle: Clock["hourCycle"],
  usesStandIns: boolean,
): string | undefined {
  const date = madeAtMs === null ? undefined : madeOn(madeAtMs, hourCycle);
  if (usesStandIns) {
    return date;
  }
  if (date === undefined) {
    return device ?? undefined;
  }
  return device === null ? date : m.backups_made_on({ date, device });
}

export function holdsWords(holds: BackupHolds | null): string {
  if (holds === null) {
    return m.backups_holds_uncounted();
  }
  return m.backups_holds_counts({
    books: m.backups_holds_books({ count: holds.books }),
    bookmarks: m.backups_holds_bookmarks({ count: holds.bookmarks }),
    categories: m.backups_holds_categories({ count: holds.categories }),
    tags: m.backups_holds_tags({ count: holds.tags }),
  });
}

export function outOfSpaceWords(): string {
  return phoneOrTablet(m.backups_out_of_space, m.backups_out_of_space_tablet);
}

const REFUSALS = {
  notABackup: m.backups_not_a_backup,
  damaged: m.backups_damaged,
  fromNewerApp: m.backups_from_newer,
  needsMoreMemory: () =>
    phoneOrTablet(m.backups_open_memory, m.backups_open_memory_tablet),
  unreadable: m.backups_unreadable,
} satisfies Record<Refusal, () => string>;

export function refusalWords(refusal: Refusal): string {
  return REFUSALS[refusal]();
}

const COPY_FAILURES = {
  unwritable: m.backups_copy_failed,
  nameTaken: m.backups_copy_name_taken,
  placeRefused: m.save_place_refused,
  needsMoreMemory: () =>
    phoneOrTablet(m.backups_copy_memory, m.backups_copy_memory_tablet),
  tooLarge: m.backups_copy_too_large,
  passwordEmpty: m.backups_copy_failed,
  passwordTooLong: m.backups_password_too_long,
} satisfies Record<CopyFailure, () => string>;

export function copyFailureWords(failure: CopyFailure): string {
  return COPY_FAILURES[failure]();
}

/** Where Android says a copy was saved, as "Drive › Backups", with stand-ins under Screenshot mode, or undefined when it tells nothing. */
export function savedPlace(
  provider: string | null,
  folder: string | null,
  usesStandIns: boolean,
): string | undefined {
  const parts = [provider, folder].filter(
    (part): part is string => part !== null && part !== "",
  );
  if (parts.length === 0) {
    return undefined;
  }
  return shownPlace(parts.join(" › "), usesStandIns);
}

export function savedWords(place: string | undefined): string {
  return place === undefined
    ? m.backups_saved()
    : m.backups_saved_to({ place });
}

/** What to say of a restore or an Undo that stopped before its end and changed nothing. */
export function unfinishedRestoreWords(work: "restoring" | "undoing"): string {
  return work === "undoing"
    ? m.backups_undo_unfinished()
    : m.backups_restore_unfinished();
}
