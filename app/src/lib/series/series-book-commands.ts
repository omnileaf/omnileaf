import { BookmarkX } from "@lucide/svelte";

import { reportFailure } from "#lib/errors/report-failure.ts";

import {
  type ClearedBookmarks,
  commands,
  type ReadMark,
  type RemovalReport,
  type RemovalTarget,
  type SeriesBook,
} from "#lib/ipc/bindings.ts";
import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { showBookFile } from "#lib/page/show-file.ts";
import type { ListState } from "#lib/paging/paged-list.svelte.ts";
import { readingReportsFor } from "#lib/reader/reading-report.ts";
import { m } from "#lib/paraglide/messages.js";

type BookId = SeriesBook["id"];

const FIRST_PAGE = 0;

export interface BookmarkOutcome {
  readonly newlyBookmarked: readonly BookId[];
  readonly failed: boolean;
}

export interface SeriesBookCommands {
  readonly mark: (picked: BookId[], read: ReadMark) => Promise<boolean>;
  readonly markWithUndo: (
    picked: BookId[],
    read: ReadMark,
    title?: () => string,
  ) => Promise<boolean>;
  readonly bookmark: (picked: BookId[]) => Promise<BookmarkOutcome>;
  readonly undoBookmark: (book: BookId) => Promise<void>;
  readonly removeBookmarks: (
    picked: BookId[],
  ) => Promise<ClearedBookmarks[] | undefined>;
  readonly restoreBookmarks: (
    cleared: readonly ClearedBookmarks[],
  ) => Promise<boolean>;
  readonly remove: (
    targets: RemovalTarget[],
    deleteFiles: boolean,
  ) => Promise<RemovalReport | undefined>;
  readonly showFile: (book: BookId) => void;
}

export function seriesBookCommands({
  listName,
  listed,
  bookmarks,
  notices,
  readAgain,
  onMarked,
}: {
  bookmarks: Pick<typeof commands, "bookmarkPages" | "clearBookmarks">;
  listName: () => string;
  listed: () => ListState<SeriesBook> | undefined;
  notices: Pick<Notices, "show" | "offerUndo" | "showUndoRetry">;
  readAgain: () => void;
  onMarked?: (
    books: readonly BookId[],
    mark: ReadMark,
    before: ListState<SeriesBook> | undefined,
  ) => void;
}): SeriesBookCommands {
  function sayBookmarkFailed(): void {
    notices.show({
      tone: "warning",
      icon: BookmarkX,
      title: m.series_bookmark_failed(),
      body: m.series_bookmark_failed_body(),
      mayLapse: true,
    });
  }

  async function mark(picked: BookId[], read: ReadMark): Promise<boolean> {
    const before = listed();
    const marked = await readingReportsFor(document).send(() =>
      commands.markBooks(picked, read),
    );
    if (marked.status === "error") {
      return false;
    }
    onMarked?.(picked, read, before);
    readAgain();
    return true;
  }

  async function markWithUndo(
    picked: BookId[],
    read: ReadMark,
    title?: () => string,
  ): Promise<boolean> {
    const before = listed();
    try {
      const marked = await readingReportsFor(document).send(() =>
        commands.markBooksUndoable(picked, read),
      );
      if (marked.status === "error") {
        return false;
      }
      if (marked.data !== null) {
        onMarked?.(picked, read, before);
        const count = picked.length;
        const message =
          title?.() ??
          (read === "read"
            ? m.series_marked_read({ count })
            : m.series_marked_unread({ count }));
        offerLibraryUndo(notices, message, marked.data, readAgain);
        readAgain();
      }
      return true;
    } catch (error) {
      reportFailure(error);
      return false;
    }
  }

  async function bookmark(picked: BookId[]): Promise<BookmarkOutcome> {
    const list = listed();
    if (list?.kind !== "loaded") {
      reportError(
        new Error(`read the books of ${listName()} to bookmark them`),
      );
      sayBookmarkFailed();
      return { newlyBookmarked: [], failed: true };
    }
    const alreadyBookmarked = new Set(
      list.items.filter((book) => book.isBookmarked).map((book) => book.id),
    );
    const toBookmark = picked.filter((id) => !alreadyBookmarked.has(id));
    const results = await Promise.all(
      toBookmark.map(async (id) => {
        const result = await bookmarks.bookmarkPages(id, [FIRST_PAGE], true);
        return result.status === "ok" ? id : undefined;
      }),
    );
    const newlyBookmarked = results.filter((id) => id !== undefined);
    const failed = newlyBookmarked.length < toBookmark.length;
    if (failed) {
      sayBookmarkFailed();
    }
    readAgain();
    return { newlyBookmarked, failed };
  }

  async function undoBookmark(book: BookId): Promise<void> {
    const result = await bookmarks.bookmarkPages(book, [FIRST_PAGE], false);
    readAgain();
    if (result.status === "error") {
      sayBookmarkFailed();
    }
  }

  async function removeBookmarks(
    picked: BookId[],
  ): Promise<ClearedBookmarks[] | undefined> {
    const cleared = await bookmarks.clearBookmarks(picked);
    readAgain();
    if (cleared.status === "error") {
      sayBookmarkFailed();
      return undefined;
    }
    return cleared.data;
  }

  async function restoreBookmarks(
    cleared: readonly ClearedBookmarks[],
  ): Promise<boolean> {
    const results = await Promise.all(
      cleared.map(({ book, pages }) =>
        bookmarks.bookmarkPages(book, pages, true),
      ),
    );
    readAgain();
    const isKept = results.every((result) => result.status === "ok");
    if (!isKept) {
      sayBookmarkFailed();
    }
    return isKept;
  }

  async function remove(
    targets: RemovalTarget[],
    deleteFiles: boolean,
  ): Promise<RemovalReport | undefined> {
    const removed = await commands.removeFromLibrary(targets, deleteFiles);
    if (removed.status === "error") {
      noticeFailureOf(
        notices,
        removed.error,
        m.remove_failed({ count: targets.length }),
        MAY_LAPSE,
      );
      return undefined;
    }
    readAgain();
    return removed.data;
  }

  return {
    mark,
    markWithUndo,
    bookmark,
    undoBookmark,
    removeBookmarks,
    restoreBookmarks,
    remove,
    showFile: (book) => {
      showBookFile(book, notices);
    },
  };
}
