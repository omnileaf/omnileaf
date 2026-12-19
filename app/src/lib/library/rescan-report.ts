import type {
  FileChanges,
  LibraryFolder,
  RescanOutcome,
  SkippedType,
} from "#lib/ipc/bindings.ts";
import { assertNever } from "#lib/assert-never.ts";
import { m } from "#lib/paraglide/messages.js";

import { folderTitle } from "./folder-title";
import { unsupportedLines } from "./unsupported-lines";

type Counted = (inputs: { count: number }) => string;

type Change = "added" | "updated" | "moved" | "removed";

type UnreadableCount = "unreadableBooks" | "unreadableFolders";

const CHANGE_LINES = [
  ["added", m.library_rescan_added, m.library_rescan_added_uncounted],
  ["updated", m.library_rescan_updated, m.library_rescan_updated_uncounted],
  ["moved", m.library_rescan_moved, m.library_rescan_moved_uncounted],
  ["removed", m.library_rescan_removed, m.library_rescan_removed_uncounted],
] as const satisfies readonly (readonly [Change, Counted, () => string])[];

const UNREADABLE_BOOK_LINES = [
  ["unreadableBooks", m.library_folder_unreadable_books],
] as const satisfies readonly (readonly [UnreadableCount, Counted])[];

const UNREADABLE_FOLDER_LINES = [
  ["unreadableFolders", m.library_folder_unreadable_subfolders],
] as const satisfies readonly (readonly [UnreadableCount, Counted])[];

export function rescanReport(
  folder: LibraryFolder,
  outcome: RescanOutcome,
  skippedTypes: readonly SkippedType[],
): string[] {
  const name = folderTitle(folder);
  switch (outcome.kind) {
    case "unreachable":
      return [m.library_rescan_unreachable({ name })];
    case "foundEmpty":
      return [];
    case "rescanned":
      return rescannedReport(name, outcome, skippedTypes);
    default:
      return assertNever(outcome);
  }
}

function rescannedReport(
  name: string,
  outcome: FileChanges,
  skippedTypes: readonly SkippedType[],
): string[] {
  const changed = changeLines(outcome);
  const headline =
    changed.length === 0
      ? m.library_rescan_up_to_date({ name })
      : m.library_rescan_done({ name });
  return [
    headline,
    ...changed,
    ...countedLines(outcome, UNREADABLE_BOOK_LINES),
    ...unsupportedLines(outcome.unsupportedBooks, skippedTypes),
    ...countedLines(outcome, UNREADABLE_FOLDER_LINES),
  ];
}

function changeLines(changes: FileChanges): string[] {
  return CHANGE_LINES.flatMap(([change, counted, uncounted]) => {
    const count = changes[change];
    if (count === null) {
      return [uncounted()];
    }
    return count > 0 ? [counted({ count })] : [];
  });
}

function countedLines(
  changes: FileChanges,
  lines: readonly (readonly [UnreadableCount, Counted])[],
): string[] {
  return lines
    .filter(([change]) => changes[change] > 0)
    .map(([change, line]) => line({ count: changes[change] }));
}
