import type { BookSection, SeriesBook } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

export type CoverListItem =
  | { readonly kind: "heading"; readonly section: BookSection }
  | { readonly kind: "book"; readonly book: SeriesBook };

export interface CoverBookState {
  readonly line: string | undefined;
  readonly canChoose: boolean;
}

/** Puts each section's name above its books; a book in no section stays under the heading before it. */
export function underHeadings(
  books: readonly SeriesBook[],
): readonly CoverListItem[] {
  let current: BookSection | undefined;
  return books.flatMap((book): CoverListItem[] => {
    const isFirst = book.section !== null && book.section !== current;
    if (book.section === null || !isFirst) {
      return [{ kind: "book", book }];
    }
    current = book.section;
    return [
      { kind: "heading", section: current },
      { kind: "book", book },
    ];
  });
}

/** What a book's row says beneath its name, and whether its pages can be shown. */
export function coverBookState(
  { id, file, pageCount }: SeriesBook,
  away: readonly SeriesBook["id"][],
): CoverBookState {
  if (file.kind === "missing") {
    return { line: m.reader_jump_file_missing(), canChoose: false };
  }
  if (file.kind === "notConnected" || away.includes(id)) {
    return { line: m.library_not_connected(), canChoose: false };
  }
  return {
    line:
      pageCount === null
        ? undefined
        : m.series_page_count({ count: pageCount }),
    canChoose: true,
  };
}
