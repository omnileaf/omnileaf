import { BookmarkX } from "@lucide/svelte";
import { createContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import type { commands, OpenedBook } from "#lib/ipc/bindings.ts";
import { failureNotice, type Outcome } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import { bookStandIn } from "#lib/series/series-stand-ins.ts";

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
  readonly write: (change: Change) => Promise<Outcome>;
  readonly displayTitle: () => string;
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
  #pending = $state<Promise<Outcome>>();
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
      isPending: () => this.#pending !== undefined,
      change: (change, feedback) => {
        if (reader.isOpen && this.#pending === undefined) {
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

  async #apply(change: Change, intent: Intent, retry?: Change): Promise<void> {
    const release = this.#retain();
    try {
      while (this.#pending !== undefined) {
        await this.#pending;
      }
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
      this.#pending = this.source
        .write(attempt)
        .catch((error: unknown): Outcome => ({
          status: "error",
          error,
        }));
      const saved = await this.#pending;
      this.#pending = undefined;
      if (saved.status === "error") {
        if (!isCoreFailure(saved.error)) {
          reportFailure(saved.error);
        }
        if (intent.kind === "undo" || intent.reader.isOpen) {
          this.#showRetry(attempt, intent);
        }
        return;
      }
      for (const page of pages) {
        if (change.isOn) {
          this.#pages.add(page);
        } else {
          this.#pages.delete(page);
        }
        this.#saved.set(page, attempt);
      }
      if (intent.reader.isOpen) {
        settle?.();
      }
      if (
        intent.kind === "change" &&
        intent.offersUndo &&
        (intent.reader.isOpen || !change.isOn)
      ) {
        this.#offerUndo(attempt, intent.reader);
      }
    } finally {
      release();
    }
  }
}

export class ReaderBookmarks {
  readonly #books = new SvelteMap<OpenedBook["id"], BookBookmarks>();

  constructor(
    private readonly notices: Notices,
    private readonly write: typeof commands.bookmarkPages,
    private readonly isMasked: () => boolean,
  ) {}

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
          write: ({ pages, isOn }) => this.write(id, [...pages], isOn),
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
