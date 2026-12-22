import { BookmarkX } from "@lucide/svelte";
import { createContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import type {
  ClearedBookmarks,
  commands,
  OpenedBook,
  LibraryUndoOutcome,
} from "#lib/ipc/bindings.ts";
import type { Outcome } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import { bookStandIn } from "#lib/series/series-stand-ins.ts";

import {
  BookmarkNoteDrafts,
  bookmarkNoteText,
  type NoteDraft,
} from "./bookmark-note-drafts.svelte.ts";

import { keepBookmarkNoteWrite } from "./bookmark-note-writes.ts";

type UndoId = Parameters<typeof commands.undoLibraryChange>[0];
type BookmarkWrite =
  | Extract<Outcome, { status: "error" }>
  | {
      readonly status: "ok";
      readonly changed: readonly number[];
      readonly undo: UndoId | null;
    };

interface Change {
  readonly pages: readonly number[];
  readonly isOn: boolean;
}

interface Reader {
  isOpen: boolean;
  captureSettlement: (() => () => void) | undefined;
}

interface Intent {
  readonly reader: Reader;
  readonly offersUndo: boolean;
}

interface Retry {
  readonly attempt: Change;
  readonly pages: readonly number[];
  readonly intent: Intent;
  readonly notice: Notice;
  readonly release: () => void;
}

export interface BookmarkNotes {
  readonly version: (page: number) => object | undefined;
  readonly draft: (page: number) => NoteDraft | undefined;
  readonly edit: (page: number, text: string) => void;
  readonly discard: (page: number) => void;
  readonly read: (page: number) => ReturnType<typeof commands.bookmarkNote>;
  readonly save: (page: number, text: string) => void;
}

interface OpenBookmarks {
  readonly pages: ReadonlySet<number>;
  readonly isPending: () => boolean;
  readonly notes: BookmarkNotes;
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
  readonly offerUndo: (change: Change, id: UndoId) => void;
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
  version(page: number): object | undefined {
    return this.#saved.get(page);
  }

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
    notes: BookmarkNotes,
  ): OpenBookmarks {
    const reader: Reader = { isOpen: true, captureSettlement };
    const release = this.#retain();
    return {
      pages: this.#pages,
      notes,
      isPending: this.source.isPending,
      change: (change, feedback) => {
        if (reader.isOpen && !this.source.isPending()) {
          void this.#apply(change, {
            reader,
            offersUndo: feedback === "undo",
          });
        }
      },
      close: () => {
        reader.isOpen = false;
        reader.captureSettlement = undefined;
        for (const retry of this.#retries) {
          if (retry.intent.reader === reader) {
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

  hasPage(page: number): boolean {
    return this.#pages.has(page);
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
    const isOpen = (): boolean => intent.reader.isOpen;
    if (!isOpen()) return;
    const pages = retry === undefined ? change.pages : this.#remaining(retry);
    if (pages.length === 0) return;
    const attempt = { pages, isOn: change.isOn };
    const settle = intent.reader.captureSettlement?.();
    for (const page of pages) {
      this.#latest.set(page, attempt);
    }
    this.#refreshRetries(pages);
    const saved = await this.source
      .write(attempt, intent.offersUndo ? "undo" : "quiet")
      .catch((error: unknown): Extract<Outcome, { status: "error" }> => ({
        status: "error",
        error,
      }));
    if (saved.status === "error") {
      if (!isCoreFailure(saved.error)) {
        reportFailure(saved.error);
      }
      if (isOpen()) {
        this.#showRetry(attempt, intent);
      }
      return;
    }
    this.#record(attempt);
    if (isOpen()) {
      settle?.();
    }
    if (saved.undo !== null && saved.changed.length > 0) {
      this.source.offerUndo(
        { pages: saved.changed, isOn: attempt.isOn },
        saved.undo,
      );
    }
  }
}

type BookId = OpenedBook["id"];
type BookmarkCommands = Pick<
  typeof commands,
  | "bookmarkPages"
  | "clearBookmarksUndoable"
  | "removeBookmarksUndoable"
  | "bookmarkNote"
  | "setBookmarkNote"
  | "addBookmarksUndoable"
  | "undoBookmarkAddition"
  | "undoLibraryChange"
>;

interface BookmarkUndoReceipt {
  readonly kind: "addition" | "removal";
  readonly changes: readonly ClearedBookmarks[];
  readonly undo: UndoId;
}

interface BookmarkUndoStart {
  readonly turn: object | undefined;
  readonly entry: BookBookmarks | undefined;
  readonly pages: readonly (readonly [number, object | undefined])[];
}

export class ReaderBookmarks {
  readonly #books = new SvelteMap<BookId, BookBookmarks>();
  readonly #drafts = new BookmarkNoteDrafts();
  #noteMaskEpoch = 0;
  readonly #bookWrites = new SvelteMap<BookId, object>();
  readonly #pending = new SvelteMap<BookId, Promise<void>>();

  constructor(
    private readonly notices: Notices,
    private readonly core: BookmarkCommands,
    private readonly isMasked: () => boolean,
    private readonly notesReady: () => Promise<void> = () => Promise.resolve(),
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

  clearNoteDrafts(): void {
    this.#noteMaskEpoch += 1;
    this.#drafts.clear();
  }

  readonly clearBookmarksUndoable: BookmarkCommands["clearBookmarksUndoable"] =
    (books) =>
      this.#schedule(books, async () => {
        const result = await this.core.clearBookmarksUndoable(books);
        if (result.status === "ok") {
          for (const { book, pages } of result.data.cleared) {
            this.#books.get(book)?.externalChange({ pages, isOn: false });
            for (const page of pages) {
              this.#drafts.delete(book, page);
            }
          }
        }
        return result;
      });

  readonly addBookmarksUndoable: BookmarkCommands["addBookmarksUndoable"] = (
    bookmarks,
  ) =>
    this.#schedule(
      bookmarks.map(({ book }) => book),
      async () => {
        const result = await this.core.addBookmarksUndoable(bookmarks);
        if (result.status === "ok") {
          for (const { book, pages } of result.data.added) {
            this.#books.get(book)?.externalChange({ pages, isOn: true });
          }
        }
        return result;
      },
    );

  offerBookmarkUndo(
    title: string,
    receipt: BookmarkUndoReceipt,
    onRestored?: () => void,
  ): void {
    const { changes, kind, undo } = receipt;
    const books = changes.map(({ book }) => book);
    let reflected = false;
    let start: ReadonlyMap<BookId, BookmarkUndoStart> | undefined;
    offerLibraryUndo(this.notices, title, undo, {
      onRestored,
      restore: (wait) =>
        this.#schedule(
          books,
          () => {
            start ??= new SvelteMap(
              changes.map(({ book, pages }) => {
                const entry = this.#books.get(book);
                return [
                  book,
                  {
                    turn: this.#bookWrites.get(book),
                    entry,
                    pages: pages.map(
                      (page) => [page, entry?.version(page)] as const,
                    ),
                  },
                ];
              }),
            );
            return wait(async () => {
              const result = await this.#restoreBookmarks(receipt);
              if (
                !reflected &&
                result.status === "ok" &&
                result.data.outcome === "restored"
              ) {
                reflected = true;
                for (const { book, pages } of result.data.changed) {
                  const entry = this.#books.get(book);
                  const begun = start?.get(book);
                  if (entry === undefined || begun === undefined) continue;
                  const unchanged =
                    this.#bookWrites.get(book) === begun.turn
                      ? pages
                      : begun.entry === entry
                        ? begun.pages
                            .filter(
                              ([page, version]) =>
                                pages.includes(page) &&
                                entry.version(page) === version,
                            )
                            .map(([page]) => page)
                        : [];
                  if (unchanged.length > 0) {
                    entry.externalChange({
                      pages: unchanged,
                      isOn: kind === "removal",
                    });
                  }
                }
              }
              return result.status === "error"
                ? result
                : { status: "ok", data: result.data.outcome };
            });
          },
          start === undefined ? "write" : "retry",
        ),
    });
  }

  async #restoreBookmarks({
    kind,
    changes,
    undo,
  }: BookmarkUndoReceipt): Promise<
    | Extract<
        Awaited<ReturnType<typeof commands.undoLibraryChange>>,
        { status: "error" }
      >
    | {
        status: "ok";
        data: {
          outcome: LibraryUndoOutcome;
          changed: readonly ClearedBookmarks[];
        };
      }
  > {
    if (kind === "addition") {
      const result = await this.core.undoBookmarkAddition(undo);
      if (result.status === "error") return result;
      const changed = result.data.removed;
      return {
        status: "ok",
        data: {
          outcome: changed.length === 0 ? "unavailable" : "restored",
          changed,
        },
      };
    }
    const result = await this.core.undoLibraryChange(undo);
    return result.status === "error"
      ? result
      : { status: "ok", data: { outcome: result.data, changed: changes } };
  }

  async #writeBookmark(
    book: BookId,
    change: Change,
    feedback: "quiet" | "undo",
  ): Promise<BookmarkWrite> {
    const pages = [...change.pages];
    if (feedback === "quiet") {
      const result = await this.core.bookmarkPages(book, pages, change.isOn);
      return result.status === "error"
        ? result
        : { status: "ok", changed: pages, undo: null };
    }
    if (change.isOn) {
      const result = await this.core.addBookmarksUndoable([{ book, pages }]);
      return result.status === "error"
        ? result
        : {
            status: "ok",
            changed: result.data.added.flatMap((bookmark) => bookmark.pages),
            undo: result.data.undo,
          };
    }
    const result = await this.core.removeBookmarksUndoable(book, pages);
    return result.status === "error"
      ? result
      : { status: "ok", changed: pages, undo: result.data };
  }

  #notesFor(book: BookId, entry: BookBookmarks): BookmarkNotes {
    return {
      version: (page) => entry.version(page),
      draft: (page) => this.#drafts.get(book, page),
      edit: (page, text) => {
        if (!this.isMasked() && !this.#pending.has(book)) {
          this.#drafts.set(book, page, { text, status: "editing" });
        }
      },
      discard: (page) => {
        this.#drafts.delete(book, page);
      },
      read: async (page) => {
        const epoch = this.#noteMaskEpoch;
        const mayRead = (): boolean =>
          epoch === this.#noteMaskEpoch && !this.isMasked();
        const unavailable = {
          status: "error",
          error: { code: "bookmarkNotesUnavailable", message: "" },
        } as const;
        try {
          await this.notesReady();
          if (!mayRead()) return unavailable;
          const result = await this.core.bookmarkNote(book, page);
          return mayRead() ? result : unavailable;
        } catch {
          return unavailable;
        }
      },
      save: (page, text) => {
        if (this.isMasked() || this.#pending.has(book)) {
          return;
        }
        const saving: NoteDraft = { text, status: "saving" };
        this.#drafts.set(book, page, saving);
        const write = this.#schedule([book], async () => {
          const trimmed = bookmarkNoteText(text);
          if (await this.#saveNote(book, page, trimmed)) {
            if (this.#drafts.get(book, page) === saving) {
              this.#drafts.delete(book, page);
            }
            const current = this.#books.get(book);
            if (
              current !== undefined &&
              (current.hasPage(page) || trimmed !== "")
            ) {
              current.externalChange({ pages: [page], isOn: true });
            }
            return;
          }
          if (this.#drafts.get(book, page) === saving) {
            this.#drafts.set(book, page, { text, status: "failed" });
          }
        });
        void keepBookmarkNoteWrite(book, write);
      },
    };
  }

  async #saveNote(book: BookId, page: number, text: string): Promise<boolean> {
    try {
      return (
        (await this.core.setBookmarkNote(book, page, text)).status === "ok"
      );
    } catch {
      return false;
    }
  }

  async #schedule<Result>(
    books: readonly BookId[],
    run: () => Promise<Result>,
    intent: "write" | "retry" = "write",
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
      if (intent === "write") {
        for (const book of books) {
          this.#bookWrites.set(book, turn);
        }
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
          write: (change, feedback) =>
            this.#writeBookmark(id, change, feedback),
          offerUndo: (change, undo) => {
            if (!change.isOn) {
              for (const page of change.pages) this.#drafts.delete(id, page);
            }
            this.offerBookmarkUndo(savedTitle(change), {
              kind: change.isOn ? "addition" : "removal",
              changes: [{ book: id, pages: [...change.pages] }],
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
    return entry.open(captureSettlement, this.#notesFor(id, entry));
  }
}

export const [getReaderBookmarks, setReaderBookmarks] =
  createContext<ReaderBookmarks>();
