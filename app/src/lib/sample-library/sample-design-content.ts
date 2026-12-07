import type { SampleContent, TroubledFolders } from "./sample-content.ts";
import {
  NOT_STARTED,
  READ,
  type SampleSeries,
  book,
  sampleLibrary,
} from "./sample-library.ts";
import { TROUBLED_FOLDERS } from "./sample-states.ts";

const LISTED_SERIES: ReadonlySet<number> = new Set([
  1, 4, 2, 19, 3, 5, 6, 8, 9, 10, 11, 12, 7,
]);
const ADULT_SERIES = new Set([7]);
const CHAPTERS_OF_SERIES_03 = 22;
const PAGES_OF_A_SERIES_03_CHAPTER = 40;
const ISSUES_OF_SERIES_06 = 9;
const PAGES_OF_AN_ISSUE = 24;
const PAGES_OF_A_SERIES_07_VOLUME = 180;

const withBooks = (
  series: SampleSeries,
  books: SampleSeries["books"],
): SampleSeries => ({ ...series, books });

const REWRITTEN: ReadonlyMap<number, (series: SampleSeries) => SampleSeries> =
  new Map([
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
          book("Volume 3", PAGES_OF_A_SERIES_07_VOLUME),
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
  ]);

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
};

/** The content the Android phone designs draw: twelve listed series, Series 07 an 18+ series left out of the library, and the reads, categories and folders the designs name. */
export const DESIGN_CONTENT: SampleContent = {
  shelf: (sixthVolume) =>
    sampleLibrary(sixthVolume)
      .filter(({ number }) => LISTED_SERIES.has(number))
      .map((series) => REWRITTEN.get(series.number)?.(series) ?? series),
  adultSeries: ADULT_SERIES,
  adultTreatment: "hide",
  categories: new Map([
    ["reading", new Set([4, 6, 7])],
    ["manga", new Set([1, 3, 8, 11])],
    ["comics", new Set([2, 9])],
    ["plan-to-read", new Set([10])],
  ]),
  history: [
    { series: 4, book: 2, isFinished: false },
    { series: 7, book: 1, isFinished: false },
    { series: 1, book: 0, isFinished: true },
    { series: 6, book: 7, isFinished: false },
    { series: 3, book: 3, isFinished: false },
    { series: 10, book: 0, isFinished: false },
  ],
  libraryFolder: { name: "Comics", location: "Internal storage › Comics" },
  homeLocations: { android: "Internal storage › Documents › Omnileaf" },
  troubledFolders: TROUBLED,
  recentSearches: ["harbour gate", "unread manga", "Author A"],
};
