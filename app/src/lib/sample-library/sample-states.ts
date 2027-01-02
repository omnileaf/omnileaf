import type {
  DetailEdits,
  SystemClock,
  SystemContrast,
  WallpaperColours,
} from "#lib/ipc/bindings.ts";

import type {
  SampleBook,
  SampleCreator,
  SampleSeries,
} from "./sample-library.ts";

export const WALLPAPER_KINDS = ["none", "swatch"] as const;
export const CLOCK_KINDS = ["language", "12h", "24h"] as const;
export const FOLDER_KINDS = [
  "healthy",
  "trouble",
  "counting",
  "counting-further",
  "importing",
  "importing-one",
  "importing-further",
  "importing-beside-empty",
  "unreadable",
] as const;
export const SEARCH_KINDS = ["none", "harbour"] as const;
export const DETAIL_KINDS = ["folder", "file"] as const;
export const BUILD_KINDS = ["development", "release"] as const;
export const CAPTURE_KINDS = ["unavailable", "stand-in"] as const;
export const SYSTEM_CONTRAST_KINDS = [
  "unreported",
  "standard",
  "medium",
  "high",
] as const;
export const READER_KINDS = [
  "fine",
  "page-fails",
  "page-held",
  "open-fails",
  "panels",
  "spreads",
] as const;
export const PICKED_COVER_KINDS = ["fine", "small", "unreadable"] as const;

export type WallpaperKind = (typeof WALLPAPER_KINDS)[number];
export type ClockKind = (typeof CLOCK_KINDS)[number];
export type FolderKind = (typeof FOLDER_KINDS)[number];
export type SearchKind = (typeof SEARCH_KINDS)[number];
export type DetailKind = (typeof DETAIL_KINDS)[number];
export type ReaderKind = (typeof READER_KINDS)[number];
export type PickedCoverKind = (typeof PICKED_COVER_KINDS)[number];
export type BuildKind = (typeof BUILD_KINDS)[number];
export type CaptureKind = (typeof CAPTURE_KINDS)[number];
export type SystemContrastKind = (typeof SYSTEM_CONTRAST_KINDS)[number];

/** The level Android reports for each contrast the address can ask for; unreported sends none, as the sample always did. */
export const SYSTEM_CONTRASTS = {
  unreported: undefined,
  standard: "standard",
  medium: "medium",
  high: "high",
} as const satisfies Record<SystemContrastKind, SystemContrast | undefined>;

/** The name a page's path starts with when the page's read fails, as no art is drawn for it. */
export const FAILING_PAGE_PREFIX = "unreadable-";

export const SAMPLE_WALLPAPER: WallpaperColours = {
  light: {
    primary: 0x416189,
    onPrimary: 0xf8f8ff,
    primaryContainer: 0xafcefd,
    secondary: 0x556071,
    secondaryContainer: 0xd8e3f8,
    onSecondaryContainer: 0x475263,
    tertiaryContainer: 0xdacdff,
    onTertiaryContainer: 0x4d436c,
    surface: 0xf9f9fe,
    surfaceContainerLow: 0xf2f3fa,
    surfaceContainer: 0xeceef5,
    surfaceContainerHighest: 0xdfe2ec,
    onSurface: 0x2e333a,
    onSurfaceVariant: 0x5b5f67,
    outline: 0x777b83,
    outlineVariant: 0xaeb2bb,
    inverseSurface: 0x0c0e12,
    inverseOnSurface: 0x9c9da1,
    inversePrimary: 0xafcefd,
  },
  dark: {
    primary: 0xb1c8ec,
    onPrimary: 0x2a415f,
    primaryContainer: 0x3d5472,
    secondary: 0xbcc7db,
    secondaryContainer: 0x313c4c,
    onSecondaryContainer: 0xb4c0d4,
    tertiaryContainer: 0xdacdff,
    onTertiaryContainer: 0x4d436c,
    surface: 0x0c0e12,
    surfaceContainerLow: 0x111418,
    surfaceContainer: 0x161a1f,
    surfaceContainerHighest: 0x22262d,
    onSurface: 0xe2e5ef,
    onSurfaceVariant: 0xa7abb4,
    outline: 0x71767e,
    outlineVariant: 0x444850,
    inverseSurface: 0xf9f9fe,
    inverseOnSurface: 0x535559,
    inversePrimary: 0x4a6080,
  },
};

export const SYSTEM_CLOCKS = {
  language: "followsLanguage",
  "12h": "twelveHour",
  "24h": "twentyFourHour",
} as const satisfies Record<ClockKind, SystemClock>;

/** The series a rescan found no longer on disk, which the engine keeps hidden under the unavailable folder. */
export const EMPTIED_FOLDER_SERIES: ReadonlySet<number> = new Set([8, 14]);

export const TROUBLED_FOLDERS = {
  empty: {
    id: "5a4d1e00-0000-4000-8002-000000000003",
    name: "Sample Archive",
    location: "/media/Sample Archive",
  },
  counting: {
    name: "Sample Weekly",
    location: "/media/Sample Weekly",
    found: 38,
  },
  waiting: {
    name: "Sample Monthly",
    location: "/media/Sample Monthly",
  },
} as const;

const HARBOUR_SERIES_NUMBER = 22;
const HARBOUR_SERIES_ART = 2;
const HARBOUR_TAGGED_SERIES = new Map([
  [1, "Harbour life"],
  [19, "Harbour gate"],
]);
const HARBOUR_RETITLED_CHAPTERS: ReadonlyMap<
  number,
  ReadonlyMap<number, string>
> = new Map([
  [2, new Map([[3, "Volume 4 · Salt and Harbour Lights"]])],
  [4, new Map([[2, "Volume 3 · The Harbour Gate at Night"]])],
]);
const HARBOUR_WORD = /Harbour/gu;
const HARBOUR_REPLACEMENT = "Quay";
const HARBOUR_PAGES = 120;

function harbourBook(volume: number): SampleBook {
  return {
    title: `Volume ${String(volume)}`,
    pageCount: HARBOUR_PAGES + volume,
    reading: { state: "notStarted" },
    isBookmarked: false,
    isNew: false,
    file: "present",
  };
}

function withoutHarbour(book: SampleBook): SampleBook {
  return {
    ...book,
    title: book.title.replace(HARBOUR_WORD, HARBOUR_REPLACEMENT),
  };
}

function retitled(
  series: SampleSeries,
  chapters: ReadonlyMap<number, ReadonlyMap<number, string>>,
): SampleSeries {
  const titles = chapters.get(series.number);
  const tag = HARBOUR_TAGGED_SERIES.get(series.number);
  return {
    ...series,
    tags: tag === undefined ? series.tags : [...series.tags, tag],
    books: series.books.map((book, index) => {
      const title = titles?.get(index);
      return title === undefined ? withoutHarbour(book) : { ...book, title };
    }),
  };
}

/** The series a search for harbour finds by its title alone, as it is shelved: three volumes, not connected where the missing folder holds it. */
export function harbourLetters(): SampleSeries {
  return {
    number: HARBOUR_SERIES_NUMBER,
    title: "The Harbour Letters",
    art: HARBOUR_SERIES_ART,
    format: "Manga",
    creators: [],
    summary: undefined,
    tags: [],
    readingDirection: null,
    isStrip: false,
    related: [],
    books: [1, 2, 3].map(harbourBook),
  };
}

/** The shelf with a search for "harbour" finding three series and two chapter titles: the sample's other harbour chapters are named for a quay instead, and The Harbour Letters joins the end of the shelf unless the shelf already holds it. */
export function withHarbourSearch(
  shelf: SampleSeries[],
  chapters: ReadonlyMap<
    number,
    ReadonlyMap<number, string>
  > = HARBOUR_RETITLED_CHAPTERS,
): SampleSeries[] {
  const retitledShelf = shelf.map((one) => retitled(one, chapters));
  return shelf.some(({ number }) => number === HARBOUR_SERIES_NUMBER)
    ? retitledShelf
    : [...retitledShelf, harbourLetters()];
}

export const FILE_SERIES_NUMBER = 4;
const TAG_ADDED_BY_HAND = "Slice of life";

export interface FileContent {
  readonly title: string;
  readonly summary: string;
  readonly tags: readonly string[];
  readonly people: readonly SampleCreator[];
  readonly keepsSummary: boolean;
}

export const SAMPLE_FILE_CONTENT: FileContent = {
  title: "Sample Series 04 (2019 edition)",
  summary: "A lighthouse keeper’s apprentice spends a winter writing letters.",
  tags: ["Seinen", "Sea"],
  people: [
    { name: "Author A", roles: ["writer"] },
    { name: "Author C", roles: ["penciller"] },
  ],
  keepsSummary: false,
};

export function withFileDetails(
  shelf: SampleSeries[],
  file: FileContent = SAMPLE_FILE_CONTENT,
): SampleSeries[] {
  return shelf.map((series) =>
    series.number === FILE_SERIES_NUMBER
      ? { ...series, creators: file.people, tags: file.tags }
      : series,
  );
}

export interface FileDetails {
  readonly series: number;
  readonly title: string;
  readonly summary: string;
  readonly edits: DetailEdits;
}

/** What the sample's Series 04 keeps from its file and what was edited by hand, with the hand's tag and summary shown as the series shows them. */
export function fileDetailsFor(
  shown: SampleSeries,
  file: FileContent = SAMPLE_FILE_CONTENT,
): FileDetails {
  return {
    series: FILE_SERIES_NUMBER,
    title: file.title,
    summary: file.summary,
    edits: {
      title: shown.title,
      people: null,
      tags: [...file.tags, TAG_ADDED_BY_HAND],
      summary: file.keepsSummary ? null : (shown.summary ?? null),
      isMarkedAdult: false,
    },
  };
}
