import type {
  HistoryPlace,
  SampleContent,
  TroubledFolders,
} from "./sample-content.ts";
import {
  NOT_STARTED,
  READ,
  type SampleFile,
  type SampleSeries,
  book,
  sampleLibrary,
  volumes,
} from "./sample-library.ts";
import { SAMPLE_FILE_CONTENT, TROUBLED_FOLDERS } from "./sample-states.ts";

const SHELF_ORDER = [1, 4, 2, 7, 3, 5, 6, 8, 9, 10, 11, 12] as const;
const ADULT_SERIES = new Set([7, 8]);
const CHAPTERS_OF_SERIES_03 = 22;
const PAGES_OF_A_SERIES_03_CHAPTER = 40;
const ISSUES_OF_SERIES_06 = 9;
const PAGES_OF_AN_ISSUE = 24;
const PAGES_OF_A_SERIES_07_VOLUME = 180;
const PAGES_OF_A_ONE_SHOT = 96;
const SIXTH_BOOK_OF_SERIES_04 = 5;
const FIFTH_BOOK_OF_SERIES_04 = 4;
/** The designs read Series 04's fifth volume as unread and still count 2 h 36 min left, so its last two volumes are 31 pages shorter to keep the sample's reading speed at that time. */
const SHORTENED_BOOKS_OF_SERIES_04: ReadonlyMap<number, number> = new Map([
  [6, 184],
  [7, 181],
]);
const UNSUPPORTED_BOOK_TITLE = "Extras";

const LANGUAGES: ReadonlyMap<number, string | null> = new Map([
  [1, "ja"],
  [2, "en"],
  [3, "ja"],
  [4, "ja"],
  [5, null],
  [6, "en"],
  [7, "fr"],
  [8, "ja"],
  [9, "en"],
  [10, "de"],
  [11, "ja"],
  [12, "en"],
]);

const TAGS: ReadonlyMap<number, readonly string[]> = new Map([
  [2, ["Mystery", "Romance"]],
  [3, ["Sports", "Humour", "School"]],
  [5, ["Historical"]],
  [6, ["Slice of life", "Sea"]],
  [7, ["Sea", "Seinen", "Mystery"]],
  [8, ["Fantasy", "Adventure"]],
  [9, ["Horror"]],
  [10, ["Science fiction"]],
]);

const MISSING_FOLDER_SERIES = new Set([2, 7]);

const LINKED_FOLDERS = [
  {
    id: "5a4d1e00-0000-4000-8002-000000000010",
    name: "Manga",
    location: "SD card › Manga",
    series: new Set([1, 3, 8, 11, 12]),
  },
  {
    id: "5a4d1e00-0000-4000-8002-000000000011",
    name: "Comics",
    location: "Internal storage › Comics",
    series: new Set([2, 4, 6, 7, 9]),
  },
  {
    id: "5a4d1e00-0000-4000-8002-000000000012",
    name: "Books",
    location: "Internal storage › Books",
    series: new Set([5, 10]),
  },
] as const;

const at = (
  daysAgo: number,
  hour: number,
  minute: number,
): NonNullable<HistoryPlace["at"]> => ({ daysAgo, hour, minute });

const withBooks = (
  series: SampleSeries,
  books: SampleSeries["books"],
): SampleSeries => ({ ...series, books });

const REWRITTEN: ReadonlyMap<number, (series: SampleSeries) => SampleSeries> =
  new Map([
    [1, (series) => withBooks(series, volumes(3, 0))],
    [
      4,
      (series) =>
        withBooks(
          series,
          series.books.map((one, index) => ({
            ...one,
            pageCount: SHORTENED_BOOKS_OF_SERIES_04.get(index) ?? one.pageCount,
            ...(index === FIFTH_BOOK_OF_SERIES_04
              ? { reading: NOT_STARTED }
              : {}),
          })),
        ),
    ],
    [
      3,
      (series) =>
        withBooks(
          series,
          Array.from({ length: CHAPTERS_OF_SERIES_03 }, (_, index) =>
            book(
              `Chapter ${String(index + 1)}`,
              PAGES_OF_A_SERIES_03_CHAPTER,
              index === 3 ? { state: "started", page: 18 } : NOT_STARTED,
            ),
          ),
        ),
    ],
    [
      5,
      (series) =>
        withBooks(series, [book(series.title, PAGES_OF_A_ONE_SHOT, READ)]),
    ],
    [
      6,
      (series) =>
        withBooks(
          series,
          Array.from({ length: ISSUES_OF_SERIES_06 }, (_, index) =>
            book(
              `Issue ${String(index + 1)}`,
              PAGES_OF_AN_ISSUE,
              index < 7
                ? READ
                : index === 7
                  ? { state: "started", page: 3 }
                  : NOT_STARTED,
            ),
          ),
        ),
    ],
    [
      7,
      (series) =>
        withBooks(series, [
          book("Volume 1", PAGES_OF_A_SERIES_07_VOLUME, READ),
          book("Volume 2", PAGES_OF_A_SERIES_07_VOLUME, {
            state: "started",
            page: 41,
          }),
          book("Volume 3", PAGES_OF_A_SERIES_07_VOLUME, READ),
        ]),
    ],
    [
      10,
      (series) =>
        withBooks(series, [
          book("Book 1", 310, { state: "started", page: 120 }),
          book("Book 2", 300),
        ]),
    ],
    [11, (series) => withBooks(series, volumes(6, 0))],
  ]);

function named(series: SampleSeries, sixthVolume: SampleFile): SampleSeries {
  const rewritten = REWRITTEN.get(series.number)?.(series) ?? series;
  const tags = TAGS.get(series.number);
  const language = LANGUAGES.get(series.number);
  const unsupported =
    series.number === 4 && sixthVolume === "unsupported"
      ? {
          books: rewritten.books.map((one, index) =>
            index === SIXTH_BOOK_OF_SERIES_04
              ? { ...one, title: UNSUPPORTED_BOOK_TITLE }
              : one,
          ),
        }
      : {};
  return {
    ...rewritten,
    ...unsupported,
    ...(tags === undefined ? {} : { tags }),
    ...(language === undefined ? {} : { language }),
  };
}

export const DESIGN_FILE_SUMMARY =
  "A lighthouse keeper’s apprentice spends every winter writing letters to a sister across the northern sea.";

const TROUBLED: TroubledFolders = {
  empty: {
    id: TROUBLED_FOLDERS.empty.id,
    name: "Old comics",
    location: "Internal storage › Old comics",
  },
  counting: {
    name: "Manga",
    location: "SD card › Manga",
    found: TROUBLED_FOLDERS.counting.found,
  },
  waiting: {
    name: "Downloads",
    location: "Internal storage › Download",
  },
};

/** The content the Android phone designs draw: twelve series with the reads, languages, categories, tags and three folders the designs name, and Series 07 and 08 as the 18+ series. */
export const DESIGN_CONTENT: SampleContent = {
  shelf: (sixthVolume) => {
    const library = sampleLibrary(sixthVolume);
    return SHELF_ORDER.flatMap((number) => {
      const found = library.find((series) => series.number === number);
      return found === undefined ? [] : [named(found, sixthVolume)];
    });
  },
  adultSeries: ADULT_SERIES,
  adultTreatment: "show",
  categories: new Map([
    ["reading", new Set([4, 6, 7])],
    ["manga", new Set([1, 3, 8, 11])],
    ["comics", new Set([2, 9])],
    ["plan-to-read", new Set([10])],
  ]),
  history: [
    { series: 4, book: 2, isFinished: false, at: at(0, 21, 40) },
    { series: 7, book: 1, isFinished: false, at: at(0, 8, 12) },
    { series: 1, book: 0, isFinished: true, at: at(1, 22, 5) },
    { series: 6, book: 7, isFinished: false, at: at(1, 19, 30) },
    { series: 3, book: 3, isFinished: false },
    { series: 10, book: 0, isFinished: false },
  ],
  libraryFolder: { name: "Comics", location: "Internal storage › Comics" },
  homeLocations: { android: "Internal storage › Documents › Omnileaf" },
  troubledFolders: TROUBLED,
  recentSearches: ["harbour gate", "unread manga", "Author A"],
  linkedFolders: LINKED_FOLDERS,
  missingFolderSeries: MISSING_FOLDER_SERIES,
  file: { ...SAMPLE_FILE_CONTENT, summary: DESIGN_FILE_SUMMARY },
  reportLog: null,
  downloadedSeries: null,
  pickedHome: "Internal storage › Documents › Omnileaf",
  searchChapters: null,
  libraryTabs: null,
  backups: null,
};
