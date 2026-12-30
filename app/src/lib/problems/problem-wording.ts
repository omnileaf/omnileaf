import type { IconName } from "#lib/icons/names.ts";
import type { FolderProblem, MissingFolder } from "#lib/ipc/bindings.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { showsLibraryFolders } from "#lib/page/show-file.ts";
import type { DeviceWord } from "#lib/page/this-device.svelte.ts";
import { m } from "#lib/paraglide/messages.js";
import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";
import { formatBytes } from "#lib/storage/bytes.ts";

import { shownPlace } from "#lib/backups/backup-words.ts";

import type { BackupsStopped, Problem } from "./needs-attention.svelte";

export type ProblemIcon = Extract<
  IconName,
  "unplug" | "hard-drive" | "archive-restore"
>;

export interface ProblemWording {
  readonly icon: ProblemIcon;
  readonly title: string;
  readonly detail: string;
  readonly fix: string;
  /** The fix sits under the words on a phone, where its longer label leaves the words no room beside it. */
  readonly fixesBelow?: boolean;
}

const FOLDER_TITLES = {
  missing: m.missing_folder_title,
  driveDisconnected: m.attention_drive_title,
  lostAccess: m.missing_access_title,
  looksEmpty: m.library_found_empty_title,
  needsSignIn: m.missing_sign_in_title,
  needsMounting: m.missing_mount_title,
  shareUnreachable: m.missing_access_title,
} satisfies Record<FolderProblem["kind"], (inputs: { name: string }) => string>;

const FOLDER_FIXES = {
  missing: m.attention_find,
  driveDisconnected: m.attention_find,
  lostAccess: m.missing_choose_again,
  looksEmpty: m.series_show_the_folder,
  needsSignIn: m.missing_sign_in,
  needsMounting: m.missing_try_again,
  shareUnreachable: m.missing_choose_again,
} satisfies Record<FolderProblem["kind"], () => string>;

function folderDetail({ hiddenSeries, isShownAnyway }: MissingFolder): string {
  if (hiddenSeries === 0) {
    return m.library_not_connected();
  }
  if (hiddenSeries === null) {
    return isShownAnyway
      ? m.attention_shown_uncounted()
      : m.attention_hidden_uncounted();
  }
  return isShownAnyway
    ? m.attention_shown_series({ count: hiddenSeries })
    : m.attention_hidden_series({ count: hiddenSeries });
}

function missingFolderWording(
  missing: MissingFolder,
  usesStandIns: boolean,
): ProblemWording {
  const { folder, problem } = missing;
  const name = usesStandIns ? folderStandIn(folder.name) : folder.name;
  return {
    icon: "unplug",
    title: FOLDER_TITLES[problem.kind]({ name }),
    detail: folderDetail(missing),
    fix:
      problem.kind === "looksEmpty" && !showsLibraryFolders(currentPlatform())
        ? m.attention_find()
        : FOLDER_FIXES[problem.kind](),
  };
}

const SPACE_LEFT = {
  phone: m.attention_space_left_phone,
  tablet: m.attention_space_left_tablet,
  computer: m.attention_space_left,
} satisfies Record<DeviceWord, (inputs: { size: string }) => string>;

function lowSpaceWording(
  freeBytes: number,
  device: DeviceWord,
): ProblemWording {
  return {
    icon: "hard-drive",
    title: m.attention_low_space_title(),
    detail: SPACE_LEFT[device]({ size: formatBytes(freeBytes) }),
    fix: m.attention_free_up_space(),
  };
}

export interface WordingContext {
  readonly usesStandIns: boolean;
  readonly device: DeviceWord;
}

function backupsStoppedWording(
  { attention, place }: BackupsStopped,
  usesStandIns: boolean,
): ProblemWording {
  const words = {
    icon: "archive-restore",
    title: m.backups_stopped(),
    fixesBelow: true,
  } as const;
  return attention.kind === "folder"
    ? {
        ...words,
        detail:
          attention.problem === "choiceLost"
            ? m.backups_choice_lost()
            : m.backups_attention_folder({
                place: shownPlace(place, usesStandIns),
              }),
        fix:
          attention.problem === "cannotHoldBackups"
            ? m.backups_choose_folder()
            : m.backups_choose_folder_again(),
      }
    : {
        ...words,
        detail:
          attention.days === null
            ? m.backups_summary_none()
            : m.backups_attention_days({ count: attention.days }),
        fix: m.backups_back_up_now(),
      };
}

export function problemWording(
  problem: Problem,
  { usesStandIns, device }: WordingContext,
): ProblemWording {
  switch (problem.kind) {
    case "lowSpace":
      return lowSpaceWording(problem.freeBytes, device);
    case "missingFolder":
      return missingFolderWording(problem.missing, usesStandIns);
    case "backupsStopped":
      return backupsStoppedWording(problem.stopped, usesStandIns);
  }
}
