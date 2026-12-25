import type {
  CreditRole,
  ReadingDirection,
  RelatedReason,
} from "#lib/ipc/bindings.ts";

export type SampleArt = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type SampleFile = "present" | "missing" | "damaged" | "unsupported";

export type SampleReading =
  | { readonly state: "notStarted" }
  | { readonly state: "started"; readonly page: number }
  | { readonly state: "read" };

export interface SampleBook {
  readonly title: string;
  /** The title the book's own details give, where its name does not hold one after its number. */
  readonly ownTitle?: string;
  readonly pageCount: number;
  readonly reading: SampleReading;
  readonly isBookmarked: boolean;
  readonly isNew: boolean;
  readonly file: SampleFile;
  readonly slot?: number;
  /** The tone of the book's cover, where it differs from its series'. */
  readonly art?: SampleArt;
  /** A book whose file sits in the missing folder while the rest of its series does not. */
  readonly inMissingFolder?: boolean;
  /** The volume folder a chapter is filed in, where its title does not name the volume. */
  readonly volume?: number;
}

export interface SampleCreator {
  readonly name: string;
  readonly roles: CreditRole[];
}

export interface SampleSeries {
  readonly number: number;
  readonly title: string;
  readonly art: SampleArt;
  readonly format: string;
  readonly creators: readonly SampleCreator[];
  readonly summary: string | undefined;
  readonly tags: readonly string[];
  readonly readingDirection: ReadingDirection | null;
  readonly isStrip: boolean;
  readonly related: readonly SampleRelation[];
  readonly books: readonly SampleBook[];
  readonly language?: string | null;
  readonly year?: number;
}

export interface SampleRelation {
  readonly number: number;
  readonly reason: RelatedReason;
}

const ID_PREFIX = "5a4d1e00-0000-4000";
const SERIES_DIGITS = 12;
const BOOK_DIGITS = 6;

export function sampleSeriesId(series: number): string {
  return `${ID_PREFIX}-8000-${String(series).padStart(SERIES_DIGITS, "0")}`;
}

export function sampleBookId(series: number, book: number): string {
  return `${ID_PREFIX}-8001-${String(series).padStart(BOOK_DIGITS, "0")}${String(book).padStart(BOOK_DIGITS, "0")}`;
}

export const NOT_STARTED: SampleReading = { state: "notStarted" };
export const READ: SampleReading = { state: "read" };

export function book(
  title: string,
  pageCount: number,
  reading: SampleReading = NOT_STARTED,
): SampleBook {
  return {
    title,
    pageCount,
    reading,
    isBookmarked: false,
    isNew: false,
    file: "present",
  };
}

export function volumes(
  count: number,
  readUpTo: number,
  pages = 180,
): SampleBook[] {
  return Array.from({ length: count }, (_, index) =>
    book(
      `Volume ${String(index + 1)}`,
      pages + ((index * 7) % 23),
      index < readUpTo ? READ : NOT_STARTED,
    ),
  );
}

const SAMPLE_04_PAGES = [188, 176, 192, 184, 190, 186, 200, 196] as const;
export const STRIP_SERIES_NUMBER = 20;
export const STRIP_CHAPTERS = 12;
export const STRIP_CHAPTER_PAGES = 64;
const STRIP_SAVED_PAGE = 41;

/** The strip series' chapters: those before the current one read, the current one saved partway, the rest unread. */
export function stripChapters(
  count = STRIP_CHAPTERS,
  current = STRIP_CHAPTERS,
): SampleBook[] {
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const reading: SampleReading =
      number < current
        ? READ
        : number === current
          ? { state: "started", page: STRIP_SAVED_PAGE }
          : NOT_STARTED;
    return book(`Chapter ${String(number)}`, STRIP_CHAPTER_PAGES, reading);
  });
}
const SAMPLE_04_SAVED_PAGE = 14;
const SAMPLE_04_SECOND_SAVED_PAGE = 31;

function sample04Books(sixth: SampleFile): SampleBook[] {
  return SAMPLE_04_PAGES.map((pageCount, index) => {
    const number = index + 1;
    const reading: SampleReading =
      number <= 2
        ? READ
        : number === 3
          ? { state: "started", page: SAMPLE_04_SAVED_PAGE }
          : number === 5
            ? { state: "started", page: SAMPLE_04_SECOND_SAVED_PAGE }
            : NOT_STARTED;
    return {
      ...book(`Volume ${String(number)}`, pageCount, reading),
      isBookmarked: number === 2 || number === 5,
      isNew: number === 8,
      file: number === 6 ? sixth : "present",
    };
  });
}

export const LONG_CHAPTER_TITLES: Readonly<Record<number, string>> = {
  144: "The Night Ferry",
  145: "Salt and Lanterns",
  146: "A Letter Unsent",
  147: "Fog over the Harbour",
  148: "The Harbour Gate at Night",
  149: "Low Tide",
  150: "What the Keeper Kept",
  151: "North Wind",
  152: "An Empty Chair at Supper That Nobody Mentions",
  153: "Morning Bells",
  154: "The Second Letter",
};
const LONG_SERIES_CHAPTERS = 154;
const LONG_SERIES_CURRENT = 148;
const LONG_SERIES_SAVED_PAGE = 9;
const LONG_SERIES_BOOKMARKED = 146;

function longSeriesBooks(): SampleBook[] {
  return Array.from({ length: LONG_SERIES_CHAPTERS }, (_, index) => {
    const number = index + 1;
    const name = LONG_CHAPTER_TITLES[number];
    const title =
      name === undefined
        ? `Chapter ${String(number)}`
        : `Chapter ${String(number)} · ${name}`;
    const reading: SampleReading =
      number < LONG_SERIES_CURRENT
        ? READ
        : number === LONG_SERIES_CURRENT
          ? { state: "started", page: LONG_SERIES_SAVED_PAGE }
          : NOT_STARTED;
    const pageCount =
      number < LONG_SERIES_CURRENT
        ? 22
        : number === LONG_SERIES_CURRENT
          ? 24
          : 26;
    return {
      ...book(title, pageCount, reading),
      isBookmarked: number === LONG_SERIES_BOOKMARKED,
    };
  });
}

export const LONG_TITLE =
  "The Lighthouse Keeper’s Apprentice Spends Every Winter Writing Letters to a Sister Across the Northern Sea";

const AUTHOR_A = "Author A";

const FILED_CHAPTERS = [
  ["Volume 1 · Chapter 1", READ],
  ["Volume 1 · Chapter 2", READ],
  ["Volume 1 · Chapter 3", READ],
  ["Volume 1 · Chapter 4", READ],
  ["Volume 2 · Chapter 5", READ],
  ["Volume 2 · Chapter 6", { state: "started", page: 11 }],
  ["Volume 2 · Chapter 7", NOT_STARTED],
  ["Volume 2 · Chapter 8", NOT_STARTED],
  ["Chapter 9", NOT_STARTED],
  ["Chapter 10", NOT_STARTED],
] as const satisfies readonly (readonly [string, SampleReading])[];
const FILED_CHAPTER_PAGES = 28;

function filedChapters(): SampleBook[] {
  return FILED_CHAPTERS.map(([title, reading]) =>
    book(title, FILED_CHAPTER_PAGES, reading),
  );
}

export function series(
  number: number,
  title: string,
  art: SampleArt,
  books: readonly SampleBook[],
  details: Partial<
    Pick<
      SampleSeries,
      | "format"
      | "creators"
      | "summary"
      | "tags"
      | "readingDirection"
      | "isStrip"
      | "related"
    >
  > = {},
): SampleSeries {
  return {
    number,
    title,
    art,
    format: details.format ?? "Manga",
    creators: details.creators ?? [],
    summary: details.summary,
    tags: details.tags ?? [],
    readingDirection: details.readingDirection ?? null,
    isStrip: details.isStrip ?? false,
    related: details.related ?? [],
    books,
  };
}

export const OWN_TITLE = "Last Train to Breakwater Station";
const VOLUME_WITH_AN_OWN_TITLE = 1;

function volumesWithAnOwnTitle(): SampleBook[] {
  return volumes(4, 0).map((one, index) =>
    index === VOLUME_WITH_AN_OWN_TITLE ? { ...one, ownTitle: OWN_TITLE } : one,
  );
}

function numbered(number: number): string {
  return `Sample Series ${String(number).padStart(2, "0")}`;
}

/** The library drawn on the "Omnileaf interface v2" boards, newest first, so sorting by date added in descending order lists it as the boards do. */
export function sampleLibrary(sixthVolume: SampleFile): SampleSeries[] {
  return [
    series(1, numbered(1), 1, volumes(12, 9), {
      creators: [{ name: AUTHOR_A, roles: ["writer", "penciller"] }],
    }),
    series(4, numbered(4), 2, sample04Books(sixthVolume), {
      creators: [{ name: AUTHOR_A, roles: ["writer", "penciller"] }],
      summary:
        "A lighthouse keeper’s apprentice spends a winter at the harbour gate, writing letters to a sister across the northern sea.",
      tags: ["Slice of life", "Seinen", "Sea", "Letters"],
      related: [
        { number: 7, reason: { kind: "sameWriter" } },
        { number: 6, reason: { kind: "sharedTag", tag: "Slice of life" } },
        { number: 1, reason: { kind: "sameWriter" } },
      ],
    }),
    series(2, numbered(2), 3, volumes(5, 5)),
    series(
      19,
      LONG_TITLE,
      4,
      [
        book("Volume 1 · Arrival at the Harbour Gate", 212, READ),
        book("Volume 2 · The Lighthouse Keeper and the Long Winter", 230, READ),
        book("Volume 3 · Letters from Across the Northern Sea", 224),
      ],
      {
        format: "Light novel",
        creators: [
          { name: AUTHOR_A, roles: ["writer"] },
          { name: "Author B", roles: ["writer"] },
          { name: "Author C", roles: ["penciller"] },
          { name: "Author D", roles: ["penciller"] },
        ],
        summary:
          "A lighthouse keeper’s apprentice spends a winter at the harbour gate, writing letters to a sister across the northern sea.",
        tags: ["Slice of life", "Sea", "Letters"],
      },
    ),
    series(3, numbered(3), 5, volumes(22, 0), {
      readingDirection: "rightToLeft",
    }),
    series(5, numbered(5), 1, volumes(1, 1)),
    series(6, numbered(6), 3, volumes(9, 7), {
      creators: [{ name: AUTHOR_A, roles: ["writer"] }],
      tags: ["Slice of life"],
    }),
    series(8, numbered(8), 2, volumesWithAnOwnTitle()),
    series(9, numbered(9), 4, volumes(14, 14)),
    series(10, numbered(10), 5, volumes(2, 0)),
    series(11, numbered(11), 1, longSeriesBooks()),
    series(12, numbered(12), 3, volumes(30, 0)),
    series(7, numbered(7), 4, volumes(5, 3), {
      creators: [{ name: AUTHOR_A, roles: ["writer"] }],
    }),
    series(13, numbered(13), 5, volumes(7, 2)),
    series(14, numbered(14), 1, volumes(3, 0)),
    series(15, numbered(15), 2, volumes(11, 11)),
    series(16, numbered(16), 3, volumes(6, 1)),
    series(17, numbered(17), 4, volumes(2, 2)),
    series(18, numbered(18), 5, volumes(16, 4)),
    series(
      STRIP_SERIES_NUMBER,
      numbered(STRIP_SERIES_NUMBER),
      2,
      stripChapters(),
      {
        format: "Webtoon",
        isStrip: true,
      },
    ),
    series(21, numbered(21), 3, filedChapters()),
  ];
}
