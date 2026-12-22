import { CommandFailure } from "#lib/ipc/fake-backend.ts";

interface PageState {
  kept: boolean;
  note: string | null;
}

interface ClearedPages {
  book: string;
  pages: readonly number[];
}

const BOOKMARK_NOTE_PAGE_LIMIT = 1_000_000;

export function validateBookmarkPage(page: number): void {
  if (!Number.isInteger(page) || page < 0 || page > 0xffff_ffff) {
    throw new CommandFailure({
      code: "internal",
      message: "invalid bookmark page",
    });
  }
}

function noteText(text: string): string {
  if (text.includes(String.fromCharCode(0))) {
    throw new CommandFailure({
      code: "bookmarkNoteContainsNul",
      message: "a bookmark note cannot contain NUL characters",
    });
  }
  const trimmed = text.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
  if (Array.from(trimmed).length > 500) {
    throw new CommandFailure({
      code: "textTooLong",
      message: "that text is too long",
    });
  }
  return trimmed;
}

export class SampleBookmarks {
  readonly #books = new Map<string, Map<number, PageState>>();

  pages(book: string): number[] {
    return [...(this.#books.get(book) ?? [])]
      .filter(([, state]) => state.kept)
      .map(([page]) => page)
      .toSorted((one, other) => one - other);
  }

  note(book: string, page: number): string | null {
    validateBookmarkPage(page);
    return this.#books.get(book)?.get(page)?.note ?? null;
  }

  setNote(book: string, page: number, text: string): boolean {
    validateBookmarkPage(page);
    const trimmed = noteText(text);
    if (trimmed !== "" && page >= BOOKMARK_NOTE_PAGE_LIMIT) {
      throw new CommandFailure({
        code: "bookmarkNotePageOutOfRange",
        message: "that page is outside the range for bookmark notes",
      });
    }
    const kept = this.#books.get(book)?.get(page)?.kept ?? false;
    if (kept || trimmed !== "") {
      this.#write(book, page, { kept: true, note: trimmed || null });
    }
    return !kept && trimmed !== "";
  }

  setPages(book: string, pages: readonly number[], kept: boolean): void {
    pages.forEach(validateBookmarkPage);
    for (const page of pages) {
      const note = kept ? this.note(book, page) : null;
      this.#write(book, page, { kept, note });
    }
  }

  gather(books: readonly string[]): { book: string; pages: number[] }[] {
    return [...new Set(books)].flatMap((book) => {
      const pages = this.pages(book);
      return pages.length === 0 ? [] : [{ book, pages }];
    });
  }

  remove(
    cleared: readonly ClearedPages[],
  ): (() => "restored" | "unavailable") | null {
    const saved = cleared.flatMap(({ book, pages }) => {
      const held = this.#books.get(book);
      return [...new Set(pages)].flatMap((page) => {
        validateBookmarkPage(page);
        const before = held?.get(page);
        return before?.kept === true
          ? [{ book, page, before, after: { kept: false, note: null } }]
          : [];
      });
    });
    if (saved.length === 0) {
      return null;
    }
    for (const { book, page, after } of saved) {
      this.#write(book, page, after);
    }
    return () => {
      if (
        saved.some(
          ({ book, page, after }) => this.#books.get(book)?.get(page) !== after,
        )
      ) {
        return "unavailable";
      }
      for (const { book, page, before } of saved) {
        this.#write(book, page, before);
      }
      return "restored";
    };
  }

  #write(book: string, page: number, state: PageState): void {
    const pages = this.#books.get(book) ?? new Map<number, PageState>();
    pages.set(page, state);
    this.#books.set(book, pages);
  }
}
