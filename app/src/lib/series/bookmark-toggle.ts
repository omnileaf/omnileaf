import type { SeriesBook } from "#lib/ipc/bindings.ts";

type BookId = SeriesBook["id"];

export interface BookmarkToggle {
  readonly isBookmarking: boolean;
  readonly books: readonly BookId[];
}

export function bookmarkToggleOf(
  books: readonly Pick<SeriesBook, "id" | "isFirstPageBookmarked">[],
): BookmarkToggle {
  const notBookmarked = books.filter((book) => !book.isFirstPageBookmarked);
  const isRemoving = books.length > 0 && notBookmarked.length === 0;
  return {
    isBookmarking: !isRemoving,
    books: (isRemoving ? books : notBookmarked).map((book) => book.id),
  };
}
