import { TriangleAlert } from "@lucide/svelte";

import { commands, type ReadMark, type SeriesBook } from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import { EVERY_BOOK_IN_ORDER } from "./book-listing.ts";
import type { SeriesId } from "./series-id.ts";
import { seriesBookList } from "./series-books.svelte.ts";

type BookId = SeriesBook["id"];

export interface VolumeMarking {
  readonly series: SeriesId;
  readonly volume: number;
  readonly notices: Pick<Notices, "show" | "offerUndo">;
  readonly readAgain: () => void;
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

function sayMarkFailed(notices: VolumeMarking["notices"]): void {
  notices.show({
    tone: "warning",
    icon: TriangleAlert,
    title: m.series_mark_failed(),
  });
}

async function markChapters(
  { notices, readAgain }: VolumeMarking,
  books: BookId[],
  read: ReadMark,
): Promise<boolean> {
  const marked = await commands.markBooks(books, read);
  if (marked.status === "error") {
    sayMarkFailed(notices);
    return false;
  }
  readAgain();
  return true;
}

export async function markEveryChapterIn(
  marking: VolumeMarking,
  read: ReadMark,
): Promise<void> {
  const chapters = seriesBookList(marking.series, () => ({
    ...EVERY_BOOK_IN_ORDER,
    volume: marking.volume,
  }));
  await chapters.start();
  await chapters.loadAll();
  if (chapters.list.kind !== "loaded") {
    sayMarkFailed(marking.notices);
    return;
  }
  const changing = chapters.list.items
    .filter((book) => !isMarked(book, read))
    .map((book) => book.id);
  if (changing.length === 0 || !(await markChapters(marking, changing, read))) {
    return;
  }
  marking.notices.offerUndo({
    title: markedTitle(read, changing.length),
    undo: () => {
      void markChapters(marking, changing, opposite(read));
    },
  });
}
