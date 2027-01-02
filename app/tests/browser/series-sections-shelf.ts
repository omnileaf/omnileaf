import {
  chapterVolumesOf,
  numberingSummary,
} from "../../src/lib/sample-library/sample-numbers.ts";

import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND } from "./fixtures.ts";
import {
  ADDED_AT_MS,
  SERIES_FOLDER,
  SERIES_ID,
  SERIES_TITLE,
  type WireBook,
} from "./series-shelf.ts";

type WireRange = NonNullable<WireBook["numbers"]>;
type WireReading = WireBook["reading"];
type WireOverview = Awaited<ReturnType<FakeBackend["seriesOverview"]>>;
type WireSection = WireOverview["sections"][number];

export interface ShelvedBook {
  readonly kind: WireBook["kind"];
  readonly numbers?: WireRange;
  readonly volume?: number;
  readonly title?: string;
  readonly reading?: WireReading;
}

const PAGES = 190;
const SECTION_OF = {
  volume: "volumes",
  chapter: "chapters",
  special: "specials",
} as const;

function sectionOf(book: ShelvedBook): WireBook["section"] {
  if (book.kind === null) {
    return null;
  }
  return book.kind === "chapter" && book.volume !== undefined
    ? "volumes"
    : SECTION_OF[book.kind];
}

function readInVolume(book: WireBook): number | null {
  return book.kind === "volume" ? (book.numbers?.last ?? null) : book.volume;
}

function isFiledIn(volume: number, book: WireBook): boolean {
  return book.kind === "chapter" && book.volume === volume;
}

function fileName(book: ShelvedBook): string {
  const first = String(book.numbers?.first ?? 0).padStart(2, "0");
  return book.title ?? `${SERIES_TITLE} ${book.kind ?? "book"} ${first}.cbz`;
}

const SPECIALS_FIRST = 0;
const NUMBERED_CHAPTERS_NEXT = 1;
const UNNUMBERED_CHAPTERS_AFTER = 2;
const VOLUMES_LAST = 3;

function lastFirstPass(book: WireBook): number {
  switch (book.section) {
    case "volumes":
      return VOLUMES_LAST;
    case "chapters":
      return book.numbers === null
        ? UNNUMBERED_CHAPTERS_AFTER
        : NUMBERED_CHAPTERS_NEXT;
    case "specials":
    case null:
      return SPECIALS_FIRST;
  }
}

function newestFirst(books: readonly WireBook[]): WireBook[] {
  return books
    .toReversed()
    .toSorted((one, other) => lastFirstPass(one) - lastFirstPass(other));
}

export function volumes(...numbers: readonly number[]): ShelvedBook[] {
  return numbers.map((first) => ({
    kind: "volume",
    numbers: { first, last: first },
  }));
}

export function notPlacedYet(...titles: readonly string[]): ShelvedBook[] {
  return titles.map((title) => ({ kind: null, title }));
}

export function chapters(...numbers: readonly number[]): ShelvedBook[] {
  return numbers.map((first) => ({
    kind: "chapter",
    numbers: { first, last: first },
  }));
}

export class SectionShelf {
  #books: WireBook[];
  readonly #missing: readonly WireRange[];
  readonly listings: { readonly section: string | null | undefined }[] = [];
  readonly marked: { readonly books: string[]; readonly mark: string }[] = [];

  constructor(
    books: readonly ShelvedBook[],
    missing: readonly WireRange[] = [],
  ) {
    this.#missing = missing;
    this.#books = books.map((book, index) => ({
      id: `0190a3e4-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      position: index + 1,
      title: fileName(book),
      ownTitle: null,
      cover: null,
      addedAtMs: ADDED_AT_MS,
      reading: book.reading ?? { state: "notStarted" },
      pageCount: PAGES,
      isBookmarked: false,
      isFirstPageBookmarked: false,
      isNew: false,
      file: { kind: "present" },
      kind: book.kind,
      numbers: book.numbers ?? null,
      volume: book.volume ?? null,
      section: sectionOf(book),
    }));
  }

  idOf(index: number): string {
    const book = this.#books[index];
    if (book === undefined) {
      throw new Error(`no book at ${String(index)}`);
    }
    return book.id;
  }

  drop(section: NonNullable<WireBook["section"]>): void {
    this.#books = this.#books.filter((book) => book.section !== section);
  }

  take(ids: readonly string[]): void {
    this.#books = this.#books.filter(({ id }) => !ids.includes(id));
  }

  #sections(): WireSection[] {
    const order = ["volumes", "chapters", "specials"] as const;
    return order
      .map((section) => {
        const held = this.#books.filter((book) => book.section === section);
        return {
          section,
          bookCount: held.length,
          readCount: held.filter((book) => book.reading.state === "read")
            .length,
        };
      })
      .filter(({ bookCount }) => bookCount > 0);
  }

  #volumesRead(): WireOverview["volumesRead"] {
    const readByVolume = new Map<number, boolean>();
    for (const book of this.#books) {
      const volume =
        book.kind === "volume" ? (book.numbers?.first ?? null) : book.volume;
      if (volume !== null) {
        const isRead = book.reading.state === "read";
        readByVolume.set(volume, (readByVolume.get(volume) ?? true) && isRead);
      }
    }
    const read = [...readByVolume.values()].filter(Boolean).length;
    return readByVolume.size === 0
      ? null
      : { volumes: readByVolume.size, read };
  }

  #lastVolume(): number | null {
    const volumes = this.#books
      .map(readInVolume)
      .filter((volume) => volume !== null);
    return volumes.length === 0 ? null : Math.max(...volumes);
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
          year: null,
          bookCount: this.#books.length,
          readCount: this.#books.filter((book) => book.reading.state === "read")
            .length,
          bookmarkCount: 0,
          connection: { kind: "connected" },
          cover: null,
          folder: SERIES_FOLDER,
          folderPath: [SERIES_TITLE],
          upNext: null,
          format: null,
          creators: [],
          summary: null,
          tags: [],
          related: [],
          secondsLeft: null,
          sections: this.#sections(),
          volumesRead: this.#volumesRead(),
          missingVolumes: [...this.#missing],
          numbering: numberingSummary(this.#books),
          lastVolume: this.#lastVolume(),
        };
      },
      seriesBooks: (id, listing) => {
        this.listings.push({ section: listing.section });
        const inSection = this.#books.filter(
          (book) =>
            (listing.section == null || book.section === listing.section) &&
            (listing.volume == null || isFiledIn(listing.volume, book)),
        );
        const shown = inSection.filter(
          (book) =>
            (listing.shown !== "unread" || book.reading.state !== "read") &&
            (listing.shown !== "bookmarked" || book.isBookmarked),
        );
        const ordered =
          listing.direction === "descending" ? newestFirst(shown) : shown;
        return { books: id === SERIES_ID ? ordered : [], next: null };
      },
      seriesChapterVolumes: (id) =>
        id === SERIES_ID ? chapterVolumesOf(this.#books) : [],
      seriesVolume: (id, volume) => {
        const filed = this.#books.filter((book) => isFiledIn(volume, book));
        const [first] = filed;
        return id !== SERIES_ID || first === undefined
          ? null
          : {
              volume,
              folder: null,
              cover: null,
              bookCount: filed.length,
              readCount: filed.filter((book) => book.reading.state === "read")
                .length,
              pageCount: PAGES * filed.length,
              firstPosition: first.position,
              upNext: first,
            };
      },
      markBooksUndoable: async (books, mark) => {
        await this.backend().markBooks(books, mark);
        return 1;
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
    };
  }
}
