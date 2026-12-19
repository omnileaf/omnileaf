import type { FolderScan } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

import { unsupportedLines } from "./unsupported-lines";

export function folderNameShown(
  scan: FolderScan,
  usesStandIns: boolean,
): string {
  return usesStandIns ? folderStandIn(scan.name) : scan.name;
}

export function addsBooks(scan: FolderScan): boolean {
  return scan.books !== 0;
}

export function addedTitle(scan: FolderScan, name: string): string {
  return scan.books === null
    ? m.library_scan_added_uncounted({ name })
    : m.library_scan_added({ books: scan.books, name });
}

export function problemsIn(scan: FolderScan): string | undefined {
  const problems = [
    scan.unreadableBooks > 0
      ? m.library_folder_unreadable_books({ count: scan.unreadableBooks })
      : undefined,
    ...unsupportedLines(scan.unsupportedBooks, scan.skippedTypes),
    scan.unreadableFolders > 0
      ? m.library_folder_unreadable_subfolders({
          count: scan.unreadableFolders,
        })
      : undefined,
  ].filter((problem) => problem !== undefined);
  return problems.length === 0 ? undefined : problems.join(" ");
}
