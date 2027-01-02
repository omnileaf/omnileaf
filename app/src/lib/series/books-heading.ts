import type {
  SeriesOverview,
  SeriesVolume,
  SortDirection,
} from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

export interface BooksHeading {
  readonly title: string;
  readonly line: string;
}

export function seriesBooksHeading({
  bookCount,
  readCount,
  bookmarkCount,
}: Pick<
  SeriesOverview,
  "bookCount" | "readCount" | "bookmarkCount"
>): BooksHeading {
  return {
    title: m.series_books_heading({ count: bookCount }),
    line:
      bookmarkCount > 0
        ? m.series_read_and_bookmarked({
            read: readCount,
            bookmarked: bookmarkCount,
          })
        : m.series_read_only({ read: readCount }),
  };
}

export function volumeBooksHeading({
  bookCount,
  readCount,
  folder,
}: Pick<SeriesVolume, "bookCount" | "readCount" | "folder">): BooksHeading {
  return {
    title: m.series_chapter_count({ count: bookCount }),
    line:
      folder === null
        ? m.series_read_only({ read: readCount })
        : m.series_volume_folder_note(),
  };
}

/** A heading and the line under it on one line. */
export function countLineOf({ title, line }: BooksHeading): string {
  return m.series_count_line({ count: title, line });
}

export function volumeCountLine({
  bookCount,
  readCount,
}: Pick<SeriesVolume, "bookCount" | "readCount">): string {
  return countLineOf({
    title: m.series_chapter_count({ count: bookCount }),
    line: m.series_read_only({ read: readCount }),
  });
}

export interface ChapterCounts {
  readonly bookCount: number;
  readonly chapterCount: number;
  readonly readCount: number;
  readonly bookmarkCount: number;
}

export function chaptersOnlyHeading(
  { bookCount, chapterCount, readCount, bookmarkCount }: ChapterCounts,
  direction: SortDirection,
): BooksHeading {
  const { title, line } = seriesBooksHeading({
    bookCount,
    readCount,
    bookmarkCount,
  });
  return {
    title:
      chapterCount === bookCount
        ? m.series_chapter_count({ count: chapterCount })
        : title,
    line:
      direction === "descending"
        ? m.series_ordered_line({
            order: m.series_order_newest_first(),
            line,
          })
        : line,
  };
}
