import { BookmarkX } from "@lucide/svelte";
import { createContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import {
  type TouchResponse,
  touchResponse,
} from "#lib/haptics/touch-response.ts";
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
import { bookWords } from "#lib/series-sections/book-number-words.ts";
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

interface Confirmation {
  readonly settle: (() => void) | undefined;
  readonly respond: TouchResponse;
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
  readonly isRestoring: (page: number) => boolean;
  readonly read: (
    page: number,
    isWanted: () => boolean,
  ) => Promise<Awaited<ReturnType<typeof commands.bookmarkNote>> | undefined>;
  readonly save: (page: number, text: string) => void;
}

interface OpenBookmarks {
  readonly pages: ReadonlySet<number>;
  readonly isPending: (pages: readonly number[]) => boolean;
  readonly notes: BookmarkNotes;
  change: (change: Change, feedback: "quiet" | "undo") => void;
  close: () => void;
}

type BookmarkBook = Pick<
  OpenedBook,
  "id" | "bookmarkedPages" | "title" | "kind" | "numbers" | "position"
>;

interface BookmarkSource {
  readonly write: (
    change: Change,
    feedback: "quiet" | "undo",
  ) => Promise<BookmarkWrite>;
  readonly offerUndo: (change: Change, id: UndoId) => void;
  readonly onChanged: (pages: readonly number[]) => void;
  readonly displayTitle: () => string;
  readonly isPending: (pages: readonly number[]) => boolean;
  readonly schedule: (
    pages: readonly number[],
    run: () => Promise<void>,
  ) => Promise<void>;
}

interface PageRange {
  readonly book: BookId;
  readonly pages?: readonly number[] | undefined;
}

interface PendingWrite {
  readonly pages: readonly number[] | undefined;
  readonly finished: Promise<void>;
}

function changesPages(
  { pages }: PendingWrite,
  wanted: readonly number[] | undefined,
): boolean {
  return (
    pages === undefined ||
    wanted === undefined ||
    pages.some((page) => wanted.includes(page))
  );
}

function answerBookmark(respond: TouchResponse, isOn: boolean): void {
  respond(isOn ? "toggleOn" : "toggleOff");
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
  readonly #noteVersions = new SvelteMap<number, object>();
  readonly #retries = new SvelteSet<Retry>();
  #owners = 0;
  version(page: number): object | undefined {
    return this.#noteVersions.get(page);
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
        if (reader.isOpen && !this.source.isPending(change.pages)) {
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

  invalidateNote(page: number): void {
    this.#noteVersions.set(page, {});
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
    this.source.onChanged(change.pages);
    for (const page of change.pages) {
      if (change.isOn) {
        this.#pages.add(page);
      } else {
        this.#pages.delete(page);
      }
      this.invalidateNote(page);
    }
  }

  async #apply(change: Change, intent: Intent, retry?: Change): Promise<void> {
    const release = this.#retain();
    const confirmed: Confirmation = {
      settle: intent.reader.captureSettlement?.(),
      respond: touchResponse(),
    };
    try {
      await this.source.schedule(change.pages, () =>
        this.#write(change, { ...intent, confirmed }, retry),
      );
    } finally {
      release();
    }
  }

  async #write(
    change: Change,
    { confirmed, ...intent }: Intent & { readonly confirmed: Confirmation },
    retry?: Change,
  ): Promise<void> {
    const isOpen = (): boolean => intent.reader.isOpen;
    if (!isOpen()) return;
    const pages = retry === undefined ? change.pages : this.#remaining(retry);
    if (pages.length === 0) return;
    const attempt = { pages, isOn: change.isOn };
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
      confirmed.settle?.();
      if (saved.changed.length > 0) {
        answerBookmark(confirmed.respond, attempt.isOn);
      }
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

interface RunningBookmarkUndo {
  readonly kind: BookmarkUndoReceipt["kind"];
  readonly pages: ReadonlySet<number>;
  readonly newer: Set<number>;
}

export class ReaderBookmarks {
  readonly #books = new SvelteMap<BookId, BookBookmarks>();
  readonly #drafts = new BookmarkNoteDrafts();
  #noteMaskEpoch = 0;
  readonly #restoring = new SvelteMap<BookId, SvelteSet<RunningBookmarkUndo>>();
  readonly #pending = new SvelteMap<BookId, SvelteSet<PendingWrite>>();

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
  ) => {
    const respond = touchResponse();
    return this.#schedule([{ book, pages }], async () => {
      const saved = await this.core.bookmarkPages(book, pages, isOn);
      if (saved.status === "ok") {
        this.#reflect(book, { pages, isOn });
        answerBookmark(respond, isOn);
      }
      return saved;
    });
  };

  clearNoteDrafts(): void {
    this.#noteMaskEpoch += 1;
    this.#drafts.clear();
  }

  readonly clearBookmarksUndoable: BookmarkCommands["clearBookmarksUndoable"] =
    (books) => {
      const respond = touchResponse();
      const ranges = books.map((book) => ({ book }));
      return this.#schedule(ranges, async () => {
        const result = await this.core.clearBookmarksUndoable(books);
        if (result.status === "ok") {
          if (result.data.cleared.length > 0) {
            answerBookmark(respond, false);
          }
          for (const { book, pages } of result.data.cleared) {
            this.#reflect(book, { pages, isOn: false });
            for (const page of pages) {
              this.#drafts.delete(book, page);
            }
          }
        }
        return result;
      });
    };

  readonly addBookmarksUndoable: BookmarkCommands["addBookmarksUndoable"] = (
    bookmarks,
  ) => {
    const respond = touchResponse();
    return this.#schedule(bookmarks, async () => {
      const result = await this.core.addBookmarksUndoable(bookmarks);
      if (result.status === "ok") {
        if (result.data.added.length > 0) {
          answerBookmark(respond, true);
        }
        for (const { book, pages } of result.data.added) {
          this.#reflect(book, { pages, isOn: true });
        }
      }
      return result;
    });
  };

  offerBookmarkUndo(
    title: string,
    receipt: BookmarkUndoReceipt,
    onRestored?: () => void,
  ): void {
    const { changes, kind, undo } = receipt;
    let reflected = false;
    let requests = 0;
    let watch: ReadonlyMap<BookId, RunningBookmarkUndo> | undefined;
    const stopWatching = (): void => {
      for (const [book, entry] of watch ?? []) {
        const running = this.#restoring.get(book);
        running?.delete(entry);
        if (running?.size === 0) this.#restoring.delete(book);
      }
      watch = undefined;
    };
    offerLibraryUndo(this.notices, title, undo, {
      onRestored,
      restore: (wait) => {
        const respond = touchResponse();
        return this.#schedule(changes, () =>
          wait(async () => {
            requests += 1;
            watch ??= this.#watchRestore(receipt);
            try {
              const result = await this.#restoreBookmarks(receipt);
              if (result.status === "error") return result;
              const { outcome, changed } = result.data;
              if (!reflected && outcome === "restored") {
                reflected = true;
                answerBookmark(respond, kind === "removal");
                const begun = watch;
                stopWatching();
                for (const { book, pages } of changed) {
                  const newer = begun.get(book)?.newer;
                  const unchanged = pages.filter((page) => !newer?.has(page));
                  if (unchanged.length > 0) {
                    this.#reflect(book, {
                      pages: unchanged,
                      isOn: kind === "removal",
                    });
                  }
                }
              }
              return { status: "ok", data: outcome };
            } finally {
              requests -= 1;
              if (requests === 0) stopWatching();
            }
          }),
        );
      },
    });
  }

  #watchRestore({
    changes,
    kind,
  }: BookmarkUndoReceipt): ReadonlyMap<BookId, RunningBookmarkUndo> {
    const watch = new SvelteMap<BookId, RunningBookmarkUndo>();
    for (const { book, pages } of changes) {
      const entry = {
        kind,
        pages: new SvelteSet(pages),
        newer: new SvelteSet<number>(),
      };
      const running =
        this.#restoring.get(book) ?? new SvelteSet<RunningBookmarkUndo>();
      running.add(entry);
      this.#restoring.set(book, running);
      watch.set(book, entry);
    }
    return watch;
  }

  #markChanged(book: BookId, pages: readonly number[]): void {
    for (const restore of this.#restoring.get(book) ?? []) {
      for (const page of pages) {
        if (restore.pages.has(page)) restore.newer.add(page);
      }
    }
  }

  #reflect(book: BookId, change: Change): void {
    const entry = this.#books.get(book);
    if (entry === undefined) {
      this.#markChanged(book, change.pages);
    } else {
      entry.externalChange(change);
    }
  }

  #isRestoring(book: BookId, page: number): boolean {
    return [...(this.#restoring.get(book) ?? [])].some(
      (restore) => restore.kind === "removal" && restore.pages.has(page),
    );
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
      : {
          status: "ok",
          changed: result.data.cleared.flatMap(({ pages }) => pages),
          undo: result.data.undo,
        };
  }

  #notesFor(book: BookId, entry: BookBookmarks): BookmarkNotes {
    return {
      version: (page) => entry.version(page),
      draft: (page) => this.#drafts.get(book, page),
      edit: (page, text) => {
        if (
          !this.isMasked() &&
          !this.#isPending(book, [page]) &&
          !this.#isRestoring(book, page)
        ) {
          this.#drafts.set(book, page, { text, status: "editing" });
        }
      },
      discard: (page) => {
        this.#drafts.delete(book, page);
      },
      isRestoring: (page) => this.#isRestoring(book, page),
      read: async (page, isWanted) => {
        const epoch = this.#noteMaskEpoch;
        const mayRead = (): boolean =>
          epoch === this.#noteMaskEpoch && !this.isMasked();
        const unavailable = {
          status: "error",
          error: { code: "bookmarkNotesUnavailable", message: "" },
        } as const;
        try {
          await this.notesReady();
          if (!isWanted()) return undefined;
          if (!mayRead()) return unavailable;
          const result = await this.core.bookmarkNote(book, page);
          if (!isWanted()) return undefined;
          return mayRead() ? result : unavailable;
        } catch {
          return isWanted() ? unavailable : undefined;
        }
      },
      save: (page, text) => {
        if (
          this.isMasked() ||
          this.#isPending(book, [page]) ||
          this.#isRestoring(book, page)
        ) {
          return;
        }
        const respond = touchResponse();
        const epoch = this.#noteMaskEpoch;
        const saving: NoteDraft = { text, status: "saving" };
        this.#drafts.set(book, page, saving);
        const write = this.#schedule([{ book, pages: [page] }], async () => {
          const ready = await this.notesReady().then(
            () => true,
            () => false,
          );
          if (
            epoch !== this.#noteMaskEpoch ||
            this.isMasked() ||
            this.#drafts.get(book, page) !== saving
          )
            return;
          const trimmed = bookmarkNoteText(text);
          if (ready && (await this.#saveNote(book, page, trimmed))) {
            respond("confirm");
            if (this.#drafts.get(book, page) === saving) {
              this.#drafts.delete(book, page);
            }
            if (trimmed === "") {
              this.#books.get(book)?.invalidateNote(page);
            } else {
              this.#reflect(book, { pages: [page], isOn: true });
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

  #isPending(book: BookId, pages: readonly number[]): boolean {
    return [...(this.#pending.get(book) ?? [])].some((write) =>
      changesPages(write, pages),
    );
  }

  async #schedule<Result>(
    ranges: readonly PageRange[],
    run: () => Promise<Result>,
  ): Promise<Result> {
    const before = ranges.flatMap(({ book, pages }) =>
      [...(this.#pending.get(book) ?? [])]
        .filter((write) => changesPages(write, pages))
        .map(({ finished }) => finished),
    );
    let finish: (() => void) | undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const writes = ranges.map(({ book, pages }) => ({
      book,
      write: { pages, finished },
    }));
    for (const { book, write } of writes) {
      const pending = this.#pending.get(book) ?? new SvelteSet<PendingWrite>();
      pending.add(write);
      this.#pending.set(book, pending);
    }
    try {
      if (before.length > 0) {
        await Promise.all(before);
      }
      return await run();
    } finally {
      for (const { book, write } of writes) {
        const pending = this.#pending.get(book);
        pending?.delete(write);
        if (pending?.size === 0) {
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
    const { id, bookmarkedPages, position } = book;
    const name = bookWords(book);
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
          isPending: (pages) => this.#isPending(id, pages),
          schedule: (pages, run) => this.#schedule([{ book: id, pages }], run),
          onChanged: (pages) => {
            this.#markChanged(id, pages);
          },
          displayTitle: () => (this.isMasked() ? bookStandIn(position) : name),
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
