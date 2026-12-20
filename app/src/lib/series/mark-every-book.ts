import type {
  ReadMark,
  SeriesBook,
  SeriesBookListing,
} from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import { sayMarkFailed, sayUndoOfMarkFailed } from "./mark-failed-notice.ts";
import type { SeriesId } from "./series-id.ts";
import { seriesBookList } from "./series-books.svelte.ts";

type BookId = SeriesBook["id"];

export interface EveryBookMarking {
  readonly series: SeriesId;
  readonly listing: SeriesBookListing;
  readonly mark: (books: BookId[], read: ReadMark) => Promise<boolean>;
  readonly notices: Pick<Notices, "show" | "offerUndo">;
}

function opposite(read: ReadMark): ReadMark {
  return read === "read" ? "unread" : "read";
}

function markedTitle(read: ReadMark, count: number): string {
  return read === "read"
    ? m.series_marked_read({ count })
    : m.series_marked_unread({ count });
}

function isMarked(book: SeriesBook, read: ReadMark): boolean {
  return (book.reading.state === "read") === (read === "read");
}

export async function markEveryBook(
  { series, listing, mark, notices }: EveryBookMarking,
  read: ReadMark,
): Promise<void> {
  const markOrSay = async (
    books: BookId[],
    to: ReadMark,
    sayFailed: (notices: Pick<Notices, "show">) => void,
  ): Promise<boolean> => {
    const isDone = await mark(books, to);
    if (!isDone) {
      sayFailed(notices);
    }
    return isDone;
  };
  const every = seriesBookList(series, () => listing);
  await every.start();
  await every.loadAll();
  if (every.list.kind !== "loaded") {
    sayMarkFailed(notices);
    return;
  }
  const changing = every.list.items
    .filter((book) => !isMarked(book, read))
    .map((book) => book.id);
  if (
    changing.length === 0 ||
    !(await markOrSay(changing, read, sayMarkFailed))
  ) {
    return;
  }
  notices.offerUndo({
    title: markedTitle(read, changing.length),
    undo: () => {
      void markOrSay(changing, opposite(read), sayUndoOfMarkFailed);
    },
  });
}
