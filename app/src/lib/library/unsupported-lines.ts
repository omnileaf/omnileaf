import type { SkippedType } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { fileTypeLabel } from "#lib/reader/file-types.ts";

type Counted = (inputs: { count: number }) => string;

export function countLines(
  count: number | null,
  counted: Counted,
  uncounted: () => string,
): string[] {
  if (count === null) {
    return [uncounted()];
  }
  return count > 0 ? [counted({ count })] : [];
}

export function unreadableBookLines(count: number | null): string[] {
  return countLines(
    count,
    m.library_folder_unreadable_books,
    m.library_folder_unreadable_books_uncounted,
  );
}

export function unreadableFolderLines(count: number | null): string[] {
  return countLines(
    count,
    m.library_folder_unreadable_subfolders,
    m.library_folder_unreadable_subfolders_uncounted,
  );
}

export function unsupportedLines(
  unsupportedBooks: number | null,
  skippedTypes: readonly SkippedType[] = [],
): string[] {
  if (skippedTypes.length > 0) {
    return skippedTypes.map(({ fileType, files }) => {
      const type = fileTypeLabel(fileType);
      return files === null
        ? m.library_skipped_type_uncounted({ type })
        : m.library_skipped_type({ count: files, type });
    });
  }
  return countLines(
    unsupportedBooks,
    m.library_folder_unsupported_books,
    m.library_folder_unsupported_books_uncounted,
  );
}
