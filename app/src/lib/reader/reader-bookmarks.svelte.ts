import { BookmarkX } from "@lucide/svelte";
import { createContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import type {
  ClearedBookmarks,
  commands,
  OpenedBook,
} from "#lib/ipc/bindings.ts";
import { failureNotice, type Outcome } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import { bookStandIn } from "#lib/series/series-stand-ins.ts";

type UndoId = Parameters<typeof commands.undoLibraryChange>[0];
type BookmarkWrite = Awaited<
  ReturnType<typeof commands.removeBookmarksUndoable>
>;

interface Change {
  readonly pages: readonly number[];
  readonly isOn: boolean;
}

interface Reader {
  isOpen: boolean;
  captureSettlement: (() => () => void) | undefined;
}

type Intent =
  | {
      readonly kind: "change";
      readonly reader: Reader;
      readonly offersUndo: boolean;
    }
  | {
      readonly kind: "undo";
      readonly reader: Reader;
      readonly original: Change;
    };

interface Retry {
  readonly attempt: Change;
  readonly pages: readonly number[];
  readonly intent: Intent;
  readonly notice: Notice;
  readonly release: () => void;
}

interface OpenBookmarks {
  readonly pages: ReadonlySet<number>;
  readonly isPending: () => boolean;
  change: (change: Change, feedback: "quiet" | "undo") => void;
  close: () => void;
}

type BookmarkBook = Pick<
  OpenedBook,
  "id" | "bookmarkedPages" | "title" | "position"
>;

interface BookmarkSource {
  readonly write: (
    change: Change,
    feedback: "quiet" | "undo",
  ) => Promise<BookmarkWrite>;
  readonly offerRemovalUndo: (change: Change, id: UndoId) => void;
  readonly displayTitle: () => string;
  readonly isPending: () => boolean;
  readonly schedule: (run: () => Promise<void>) => Promise<void>;
}

function pageRange(pages: readonly number[]): { first: string; last: string } {
  const numbers = new Intl.NumberFormat(getLocale());
  return {
    first: numbers.format((pages[0] ?? 0) + 1),
    last: numbers.format((pages.at(-1) ?? 0) + 1),
  };
}

function savedTitle(change: Change): string {
  const range = pageRange(change.pages);
  if (change.pages.length === 1) {
    const page = range.first;
    return change.isOn
      ? m.reader_page_bookmarked({ page })
      : m.reader_page_bookmark_removed({ page });
  }
  return change.isOn
    ? m.reader_pages_bookmarked(range)
    : m.reader_pages_bookmark_removed(range);
}

function failureTitle(pages: readonly number[]): string {
  const range = pageRange(pages);
  return pages.length === 1
    ? m.reader_page_bookmark_change_failed({ page: range.first })
    : m.reader_pages_bookmark_change_failed(range);
}

class BookBookmarks {
  readonly #pages: SvelteSet<number>;
  readonly #latest = new SvelteMap<number, Change>();
  readonly #saved = new SvelteMap<number, Change>();
  readonly #retries = new SvelteSet<Retry>();
  #owners = 0;

  constructor(
    pages: readonly number[],
    private readonly source: BookmarkSource,
    private readonly notices: Notices,
  ) {
    this.#pages = new SvelteSet(pages);
  }

  onIdle: (() => void) | undefined;

  #retain(): () => void {
    this.#owners += 1;
    let retained = true;
    return () => {
      if (!retained) {
        return;
      }
      retained = false;
      this.#owners -= 1;
      if (this.#owners === 0) {
        this.onIdle?.();
      }
    };
  }

  open(
    captureSettlement: NonNullable<Reader["captureSettlement"]>,
  ): OpenBookmarks {
    const reader: Reader = { isOpen: true, captureSettlement };
    const release = this.#retain();
    return {
      pages: this.#pages,
      isPending: this.source.isPending,
      change: (change, feedback) => {
        if (reader.isOpen && !this.source.isPending()) {
          void this.#apply(change, {
            kind: "change",
            reader,
            offersUndo: feedback === "undo",
          });
        }
      },
      close: () => {
        reader.isOpen = false;
        reader.captureSettlement = undefined;
        for (const retry of this.#retries) {
          if (
            retry.intent.kind === "change" &&
            retry.intent.reader === reader
          ) {
            this.#removeRetry(retry);
          }
        }
        release();
      },
    };
  }

  #remaining(attempt: Change): number[] {
    return attempt.pages.filter((page) => this.#latest.get(page) === attempt);
  }

  #removeRetry(retry: Retry): void {
    if (this.#retries.delete(retry)) {
      this.notices.withdraw(retry.notice);
      retry.release();
    }
  }

  #showRetry(attempt: Change, intent: Intent): void {
    const pages = this.#remaining(attempt);
    if (pages.length === 0) {
      return;
    }
    const { displayTitle } = this.source;
    const retry: Retry = {
      attempt,
      pages,
      intent,
      release: this.#retain(),
      notice: {
        tone: "warning",
        icon: BookmarkX,
        title: failureTitle(pages),
        mayLapse: true,
        get body() {
          return displayTitle();
        },
        action: {
          label: m.reader_try_again(),
          run: () => {
            if (this.#retries.delete(retry)) {
              void this.#apply(attempt, intent, attempt);
              this.notices.withdraw(retry.notice);
              retry.release();
            }
          },
        },
        undoRetryExpired: () => {
          this.#removeRetry(retry);
        },
      },
    };
    this.#retries.add(retry);
    this.notices.show(retry.notice);
  }

  #refreshRetries(pages: readonly number[]): void {
    for (const retry of [...this.#retries]) {
      if (retry.pages.some((page) => pages.includes(page))) {
        this.#removeRetry(retry);
        this.#showRetry(retry.attempt, retry.intent);
      }
    }
  }

  #offerUndo(change: Change, reader: Reader): void {
    const release = this.#retain();
    this.notices.offerUndo({
      title: savedTitle(change),
      commit: release,
      undo: () => {
        void this.#apply(
          { pages: change.pages, isOn: !change.isOn },
          { kind: "undo", original: change, reader },
        );
        release();
      },
    });
  }

  externalChange(change: Change): void {
    const release = this.#retain();
    try {
      for (const page of change.pages) {
        this.#latest.set(page, change);
      }
      this.#record(change);
      this.#refreshRetries(change.pages);
    } finally {
      release();
    }
  }

  #record(change: Change): void {
    for (const page of change.pages) {
      if (change.isOn) {
        this.#pages.add(page);
      } else {
        this.#pages.delete(page);
      }
      this.#saved.set(page, change);
    }
  }

  async #apply(change: Change, intent: Intent, retry?: Change): Promise<void> {
    const release = this.#retain();
    try {
      await this.source.schedule(() => this.#write(change, intent, retry));
    } finally {
      release();
    }
  }

  async #write(change: Change, intent: Intent, retry?: Change): Promise<void> {
    if (intent.kind === "change" && !intent.reader.isOpen) {
      return;
    }
    const pages = (
      retry === undefined ? change.pages : this.#remaining(retry)
    ).filter(
      (page) =>
        intent.kind === "change" || this.#saved.get(page) === intent.original,
    );
    if (pages.length === 0) {
      if (intent.kind === "undo" && retry === undefined) {
        this.notices.show(failureNotice(m.undo_no_longer_available()));
      }
      return;
    }
    const attempt = { pages, isOn: change.isOn };
    const settle = intent.reader.captureSettlement?.();
    for (const page of pages) {
      this.#latest.set(page, attempt);
    }
    this.#refreshRetries(pages);
    const offersUndo = intent.kind === "change" && intent.offersUndo;
    const saved = await this.source
      .write(attempt, offersUndo ? "undo" : "quiet")
      .catch((error: unknown): Extract<Outcome, { status: "error" }> => ({
        status: "error",
        error,
      }));
    if (saved.status === "error") {
      if (!isCoreFailure(saved.error)) {
        reportFailure(saved.error);
      }
      if (intent.kind === "undo" || intent.reader.isOpen) {
        this.#showRetry(attempt, intent);
      }
      return;
    }
    this.#record(attempt);
    if (intent.reader.isOpen) {
      settle?.();
    }
    if (saved.data !== null) {
      this.source.offerRemovalUndo(attempt, saved.data);
    } else if (offersUndo && attempt.isOn) {
      this.#offerUndo(attempt, intent.reader);
    }
  }
}

type BookId = OpenedBook["id"];
type BookmarkCommands = Pick<
  typeof commands,
  | "bookmarkPages"
  | "clearBookmarksUndoable"
  | "removeBookmarksUndoable"
  | "undoLibraryChange"
>;

export class ReaderBookmarks {
  readonly #books = new SvelteMap<BookId, BookBookmarks>();
  readonly #pending = new SvelteMap<BookId, Promise<void>>();

  constructor(
    private readonly notices: Notices,
    private readonly core: BookmarkCommands,
    private readonly isMasked: () => boolean,
  ) {}

  readonly bookmarkPages: BookmarkCommands["bookmarkPages"] = (
    book,
    pages,
    isOn,
  ) =>
    this.#schedule([book], async () => {
      const saved = await this.core.bookmarkPages(book, pages, isOn);
      if (saved.status === "ok") {
        this.#books.get(book)?.externalChange({ pages, isOn });
      }
      return saved;
    });

  readonly clearBookmarksUndoable: BookmarkCommands["clearBookmarksUndoable"] =
    (books) =>
      this.#schedule(books, async () => {
        const result = await this.core.clearBookmarksUndoable(books);
        if (result.status === "ok") {
          for (const { book, pages } of result.data.cleared) {
            this.#books.get(book)?.externalChange({ pages, isOn: false });
          }
        }
        return result;
      });

  offerBookmarkUndo(
    title: string,
    receipt: {
      readonly cleared: readonly ClearedBookmarks[];
      readonly undo: UndoId;
    },
    onRestored?: () => void,
  ): void {
    const { cleared, undo } = receipt;
    const books = cleared.map(({ book }) => book);
    let reflected = false;
    offerLibraryUndo(this.notices, title, undo, {
      onRestored,
      restore: () =>
        this.#schedule(books, async () => {
          const restored = await this.core.undoLibraryChange(undo);
          if (
            !reflected &&
            restored.status === "ok" &&
            restored.data === "restored"
          ) {
            reflected = true;
            for (const { book, pages } of cleared) {
              this.#books.get(book)?.externalChange({ pages, isOn: true });
            }
          }
          return restored;
        }),
    });
  }

  async #schedule<Result>(
    books: readonly BookId[],
    run: () => Promise<Result>,
  ): Promise<Result> {
    const before = books
      .map((book) => this.#pending.get(book))
      .filter((pending) => pending !== undefined);
    let finish: (() => void) | undefined;
    const turn = new Promise<void>((resolve) => {
      finish = resolve;
    });
    for (const book of books) {
      this.#pending.set(book, turn);
    }
    try {
      if (before.length > 0) {
        await Promise.all(before);
      }
      return await run();
    } finally {
      for (const book of books) {
        if (this.#pending.get(book) === turn) {
          this.#pending.delete(book);
        }
      }
      finish?.();
    }
  }

  open(
    book: BookmarkBook,
    captureSettlement: NonNullable<Reader["captureSettlement"]>,
  ): OpenBookmarks | null {
    const { id, bookmarkedPages, title, position } = book;
    if (bookmarkedPages === null) {
      return null;
    }
    let entry = this.#books.get(id);
    if (entry === undefined) {
      entry = new BookBookmarks(
        bookmarkedPages,
        {
          write: ({ pages, isOn }, feedback) =>
            !isOn && feedback === "undo"
              ? this.core.removeBookmarksUndoable(id, [...pages])
              : this.core.bookmarkPages(id, [...pages], isOn),
          offerRemovalUndo: (change, undo) => {
            this.offerBookmarkUndo(savedTitle(change), {
              cleared: [{ book: id, pages: [...change.pages] }],
              undo,
            });
          },
          isPending: () => this.#pending.has(id),
          schedule: (run) => this.#schedule([id], run),
          displayTitle: () => (this.isMasked() ? bookStandIn(position) : title),
        },
        this.notices,
      );
      entry.onIdle = () => this.#books.delete(id);
      this.#books.set(id, entry);
    }
    return entry.open(captureSettlement);
  }
}

export const [getReaderBookmarks, setReaderBookmarks] =
  createContext<ReaderBookmarks>();
