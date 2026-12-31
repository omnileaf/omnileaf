import { isShownBy } from "../../src/lib/series/books-shown.ts";

import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND } from "./fixtures.ts";

export type WireBook = Awaited<
  ReturnType<FakeBackend["seriesBooks"]>
>["books"][number];

type WireReading = WireBook["reading"];

type WireOverview = Awaited<ReturnType<FakeBackend["seriesOverview"]>>;

export type SeriesDetails = Pick<
  WireOverview,
  "format" | "creators" | "summary" | "tags" | "related" | "secondsLeft"
>;

const NO_DETAILS: SeriesDetails = {
  format: null,
  creators: [],
  summary: null,
  tags: [],
  related: [],
  secondsLeft: null,
};

export const SERIES_ID = "0190a3e4-0000-8000-8000-0000000000a4";
export const SERIES_TITLE = "Sample Series 04";
export const SERIES_FOLDER = "Sample Library";
export const ADDED_AT_MS = 1_790_000_000_000;
export const BOOKS_PER_PAGE = 100;

export class FakeShelf {
  readonly marked: { readonly books: string[]; readonly mark: string }[] = [];
  readonly bookmarked: {
    readonly book: string;
    readonly pages: number[];
    readonly isBookmarked: boolean;
  }[] = [];
  readonly bookmarksCleared: string[][] = [];
  readonly #books: WireBook[];
  readonly #bookmarkedPages = new Map<string, Set<number>>();
  readonly #details: SeriesDetails;
  readonly #bookmarkAdditions = new Map<
    number,
    { book: string; pages: number[] }[]
  >();
  readonly #bookmarkUndo = new Map<
    number,
    { book: string; pages: number[]; notes: [number, string][] }[]
  >();
  readonly #notes = new Map<string, Map<number, string>>();
  readonly #undo = new Map<number, Map<string, WireReading>>();
  #lastUndo = 0;
  #laterPages: Promise<void> = Promise.resolve();

  constructor(
    readings: readonly WireReading[],
    details: Partial<SeriesDetails> = {},
    pageCount: number | null = null,
  ) {
    this.#details = { ...NO_DETAILS, ...details };
    this.#books = readings.map((reading, index) => ({
      id: `0190a3e4-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      position: index + 1,
      title: `${SERIES_TITLE} v${String(index + 1).padStart(2, "0")}`,
      ownTitle: null,
      addedAtMs: ADDED_AT_MS,
      reading,
      pageCount,
      isBookmarked: false,
      isFirstPageBookmarked: false,
      isNew: false,
      file: { kind: "present" },
      kind: null,
      numbers: null,
      volume: null,
      section: null,
      cover: null,
    }));
  }

  noteOn(book: string, page: number, text: string): void {
    const notes = this.#notes.get(book) ?? new Map<number, string>();
    notes.set(page, text);
    this.#notes.set(book, notes);
  }

  holdPagesAfterTheFirst(released: Promise<void>): void {
    this.#laterPages = released;
  }

  get books(): readonly WireBook[] {
    return this.#books;
  }

  bookmark(index: number): void {
    this.bookmarkPagesOf(index, [0]);
  }

  bookmarkPagesOf(index: number, pages: readonly number[]): void {
    this.#setBookmarks(this.#bookAt(index).id, pages, true);
  }

  bookmarkedPagesOf(index: number): number[] {
    return [
      ...(this.#bookmarkedPages.get(this.#bookAt(index).id) ?? []),
    ].toSorted((first, second) => first - second);
  }

  #setBookmarks(
    id: string,
    pages: readonly number[],
    isBookmarked: boolean,
  ): void {
    const kept = this.#bookmarkedPages.get(id) ?? new Set<number>();
    for (const page of pages) {
      if (isBookmarked) {
        kept.add(page);
      } else {
        kept.delete(page);
      }
    }
    this.#bookmarkedPages.set(id, kept);
    const book = this.#books.find((candidate) => candidate.id === id);
    if (book !== undefined) {
      book.isBookmarked = kept.size > 0;
      book.isFirstPageBookmarked = kept.has(0);
    }
  }

  markNew(index: number): void {
    this.#bookAt(index).isNew = true;
  }

  retitle(index: number, title: string): void {
    this.#bookAt(index).title = title;
  }

  readTo(index: number, page: number): void {
    this.#bookAt(index).reading = { state: "started", page };
  }

  titleOf(index: number): string {
    return this.#bookAt(index).title;
  }

  idOf(index: number): string {
    return this.#bookAt(index).id;
  }

  #bookAt(index: number): WireBook {
    const book = this.#books[index];
    if (book === undefined) {
      throw new Error(`the shelf has no book ${String(index)}`);
    }
    return book;
  }

  finishReading(id: string): boolean {
    const book = this.#books.find((candidate) => candidate.id === id);
    if (book === undefined || book.reading.state === "read") {
      return false;
    }
    book.reading = { state: "read" };
    return true;
  }

  backend(): FakeBackend {
    return {
      ...DEFAULT_BACKEND,
      seriesOverview: (id) => {
        if (id !== SERIES_ID) {
          return DEFAULT_BACKEND.seriesOverview(id);
        }
        return {
          id: SERIES_ID,
          localNumber: 1,
          title: SERIES_TITLE,
          bookCount: this.#books.length,
          readCount: this.#books.filter((book) => book.reading.state === "read")
            .length,
          bookmarkCount: this.#books.filter((book) => book.isBookmarked).length,
          connection: { kind: "connected" },
          cover: null,
          folder: SERIES_FOLDER,
          folderPath: [SERIES_TITLE],
          upNext: this.#upNext() ?? null,
          ...this.#details,
          year: null,
          sections: [],
          volumesRead: null,
          missingVolumes: [],
          lastVolume: null,
        };
      },
      seriesBooks: async (id, listing, after) => {
        if (after !== null) {
          await this.#laterPages;
        }
        const shown = this.#books.filter((book) =>
          isShownBy(listing.shown, book),
        );
        const ordered =
          listing.direction === "descending" ? shown.toReversed() : shown;
        const listed = id === SERIES_ID ? ordered : [];
        const start = after === null ? 0 : Number(after);
        const end = start + BOOKS_PER_PAGE;
        return {
          books: listed.slice(start, end),
          next: end < listed.length ? String(end) : null,
        };
      },
      markBooks: (books, mark) => {
        this.marked.push({ books, mark });
        for (const book of this.#books) {
          if (books.includes(book.id)) {
            book.reading =
              mark === "read" ? { state: "read" } : { state: "notStarted" };
          }
        }
        return null;
      },
      markBooksUndoable: (books, mark) => {
        const marked = mark === "read" ? "read" : "notStarted";
        const changing = this.#books.filter(
          ({ id, reading }) => books.includes(id) && reading.state !== marked,
        );
        if (changing.length === 0) {
          return null;
        }
        this.#lastUndo += 1;
        this.#undo.set(
          this.#lastUndo,
          new Map(changing.map(({ id, reading }) => [id, reading])),
        );
        void this.backend().markBooks(books, mark);
        return this.#lastUndo;
      },
      bookmarkNote: (book, page) => this.#notes.get(book)?.get(page) ?? null,
      undoLibraryChange: (id) => {
        const bookmarks = this.#bookmarkUndo.get(id);
        if (bookmarks !== undefined) {
          for (const { book, pages, notes } of bookmarks) {
            this.#setBookmarks(book, pages, true);
            for (const [page, text] of notes) {
              this.noteOn(book, page, text);
            }
          }
          this.#bookmarkUndo.delete(id);
          return "restored";
        }
        const earlier = this.#undo.get(id);
        if (earlier === undefined) {
          return "unavailable";
        }
        for (const book of this.#books) {
          const reading = earlier.get(book.id);
          if (reading !== undefined) {
            book.reading = reading;
          }
        }
        this.#undo.delete(id);
        return "restored";
      },
      dismissLibraryUndo: (id) => {
        this.#undo.delete(id);
        this.#bookmarkUndo.delete(id);
        this.#bookmarkAdditions.delete(id);
        return null;
      },
      bookmarkPages: (book, pages, isBookmarked) => {
        this.bookmarked.push({ book, pages: [...pages], isBookmarked });
        this.#setBookmarks(book, pages, isBookmarked);
        return null;
      },
      addBookmarksUndoable: (bookmarks) => {
        const added = bookmarks.flatMap(({ book, pages }) => {
          const has = new Set(this.#pagesOf(book));
          const fresh = pages.filter((page) => !has.has(page));
          if (fresh.length === 0) return [];
          this.#setBookmarks(book, fresh, true);
          this.bookmarked.push({ book, pages: fresh, isBookmarked: true });
          return [{ book, pages: fresh }];
        });
        if (added.length === 0) return { added, undo: null };
        const undo = ++this.#lastUndo;
        this.#bookmarkAdditions.set(undo, added);
        return { added, undo };
      },
      undoBookmarkAddition: (id) => {
        const added = this.#bookmarkAdditions.get(id) ?? [];
        this.#bookmarkAdditions.delete(id);
        const removed = added.flatMap(({ book, pages }) => {
          const kept = new Set(this.#pagesOf(book));
          const eligible = pages.filter(
            (page) => kept.has(page) && !this.#notes.get(book)?.has(page),
          );
          if (eligible.length === 0) return [];
          this.#setBookmarks(book, eligible, false);
          this.bookmarked.push({ book, pages: eligible, isBookmarked: false });
          return [{ book, pages: eligible }];
        });
        return { removed };
      },
      clearBookmarksUndoable: (books) => {
        this.bookmarksCleared.push([...books]);
        const cleared = this.#books
          .filter((book) => books.includes(book.id) && book.isBookmarked)
          .map(({ id }) => {
            const pages = this.#pagesOf(id);
            this.#setBookmarks(id, pages, false);
            const notes = [...(this.#notes.get(id) ?? [])];
            this.#notes.delete(id);
            return { book: id, pages, notes };
          });
        if (cleared.length === 0) {
          return { cleared: [], undo: null };
        }
        this.#lastUndo += 1;
        this.#bookmarkUndo.set(this.#lastUndo, cleared);
        return {
          cleared: cleared.map(({ book, pages }) => ({ book, pages })),
          undo: this.#lastUndo,
        };
      },
    };
  }

  #pagesOf(id: string): number[] {
    return [...(this.#bookmarkedPages.get(id) ?? [])];
  }

  #upNext(): WireBook | undefined {
    return (
      this.#books.find((book) => book.reading.state === "started") ??
      this.#books.find((book) => book.reading.state === "notStarted")
    );
  }
}
