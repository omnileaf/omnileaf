import type { SeriesBook } from "#lib/ipc/bindings.ts";

type BookId = SeriesBook["id"];

export interface BookmarkToggle {
  readonly isBookmarking: boolean;
  readonly books: readonly BookId[];
}

export interface BookmarkAction {
  readonly isBookmarking: boolean;
  readonly onBookmark: () => void;
}

export function bookmarkToggleOf(
  books: readonly Pick<SeriesBook, "id" | "isBookmarked">[],
): BookmarkToggle {
  const notBookmarked = books.filter((book) => !book.isBookmarked);
  const isRemoving = books.length > 0 && notBookmarked.length === 0;
  return {
    isBookmarking: !isRemoving,
    books: (isRemoving ? books : notBookmarked).map((book) => book.id),
  };
}
