import { afterEach, beforeEach, expect, test } from "vitest";

import type {
  ChapterHit,
  HistoryEntry,
  OpenedBook,
  SeriesBook,
  SeriesNeighbour,
  SeriesOverview,
  SeriesVolume,
} from "#lib/ipc/bindings.ts";
import type { CoverPath } from "#lib/library/cover-url.ts";
import { standInLook } from "#lib/library/series-look.ts";
import { chapterBookLine } from "#lib/search/chapter-book-line.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";
import {
  folderStandIn,
  writerStandIn,
} from "#lib/screenshot-mode/stand-ins.ts";
import type { SeriesId } from "#lib/series/series-id.ts";
import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import {
  bookRunStandIn,
  missingBooksStandIn,
  shownVolumeName,
  standInBook,
  standInBookPlace,
  standInChapterHit,
  standInHistoryEntry,
  standInOpenedBook,
  standInOverview,
  standInVolume,
} from "#lib/series/series-stand-ins.ts";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a1" as SeriesId;

beforeEach(() => {
  keepStandIns({
    series: [
      { name: SERIES, number: 7 },
      { name: "0190a3e4-0000-8000-8000-0000000000f9", number: 3 },
    ],
  });
});

afterEach(forgetStandIns);

function readEntry(): HistoryEntry {
  const book = bookIdIn("0190a3e4-0000-8000-8000-0000000000b1");
  if (book === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  return {
    book,
    bookTitle: "Hidden Story v04",
    kind: null,
    numbers: null,
    series: SERIES,
    seriesNumber: 1,
    seriesTitle: "Hidden Story",
    position: 4,
    cover: null,
    startedAtMs: 1_790_000_000_000,
    utcOffsetMinutes: 600,
    readSeconds: 90,
    readTo: { state: "page", page: 7, pageCount: 24 },
    reading: { state: "started", page: 7 },
    day: { day: 20_717, readSeconds: 600 },
  };
}

function seriesBook(position: number): SeriesBook {
  const id = bookIdIn(`0190a3e4-0000-8000-8000-0000000000c${String(position)}`);
  if (id === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  return {
    id,
    position,
    title: `Hidden Story v0${String(position)}`,
    ownTitle: null,
    addedAtMs: 1_790_000_000_000,
    reading: { state: "started", page: 14 },
    pageCount: 192,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: null,
    cover: null,
  };
}

function overview(): SeriesOverview {
  return {
    id: SERIES,
    localNumber: 1,
    title: "Hidden Story",
    bookCount: 8,
    readCount: 2,
    bookmarkCount: 0,
    connection: { kind: "connected" },
    cover: null,
    folder: null,
    folderPath: [],
    upNext: seriesBook(3),
    format: "Manga",
    creators: [
      { name: "Author A", roles: ["writer", "penciller"], seriesCount: 1 },
      { name: "Author B", roles: ["writer"], seriesCount: 1 },
      { name: "Author C", roles: ["penciller"], seriesCount: 1 },
      { name: "Author D", roles: [], seriesCount: 1 },
    ],
    summary: "A lighthouse keeper writes letters home.",
    tags: ["Sea"],
    related: [],
    secondsLeft: null,
    year: null,
    sections: [],
    volumesRead: null,
    missingVolumes: [],
    lastVolume: null,
  };
}

test("names a series page's book by its place in the series alone, since the page names the series", () => {
  const book = seriesBook(4);

  const standIn = standInBook(book);

  expect(standIn).toEqual({ ...book, title: "Book 4" });
});

test("names the book to go on with as the book list does", () => {
  const standIn = standInOverview(overview());

  expect(standIn.upNext?.title).toBe("Book 3");
});

test("names creators consistently with their page regardless of their role", () => {
  const real = overview();
  const standIn = standInOverview(real);

  expect(standIn.creators.map(({ name }) => name)).toEqual(
    real.creators.map(({ name }) => writerStandIn(name)),
  );
});

test("names a writer by the stand-in the library's writer group gives them", () => {
  const real = overview();

  const standIn = standInOverview(real);

  expect(standIn.creators[0]?.name).toBe(
    writerStandIn(real.creators[0]?.name ?? ""),
  );
});

test("shows a stand-in summary that names nothing of the series", () => {
  const standIn = standInOverview(overview());

  expect(standIn.summary).toBe(
    "A stand-in summary shows here while Screenshot mode is on.",
  );
});

test("stands in each folder down to the series' own, as the folder line names them", () => {
  const standIn = standInOverview({
    ...overview(),
    folderPath: ["Hidden Shelf", "Hidden Story"],
  });

  expect(standIn.folderPath).toEqual([
    folderStandIn("Hidden Shelf"),
    folderStandIn("Hidden Story"),
  ]);
});

test("names a history entry's series as the library does and its book by its place in the series", () => {
  const entry = readEntry();

  const standIn = standInHistoryEntry(entry);

  expect([standIn.seriesTitle, standIn.bookTitle]).toEqual([
    "Series 07",
    "Book 4",
  ]);
});

test("keeps where, when and how long a history entry was read", () => {
  const entry = readEntry();

  const standIn = standInHistoryEntry(entry);

  expect({ ...standIn, seriesTitle: "", bookTitle: "" }).toEqual({
    ...entry,
    seriesTitle: "",
    bookTitle: "",
  });
});

test("shows no cover for the books either side of a book opened in Screenshot mode", () => {
  const next = bookIdIn("0190a3e4-0000-8000-8000-0000000000b2");
  const cover =
    "thumb/v1/0190a3e4-0000-8000-8000-0000000000b2/1/1" as CoverPath;
  if (next === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  const book: OpenedBook = {
    id: next,
    title: "Hidden Story v04",
    series: SERIES,
    seriesNumber: 1,
    seriesTitle: "Hidden Story",
    pages: [],
    startPage: 0,
    reading: { state: "notStarted" },
    kind: null,
    numbers: null,
    position: 4,
    previous: null,
    next: {
      id: next,
      title: "Hidden Story v05",
      ownTitle: null,
      cover,
      reading: { state: "notStarted" },
      kind: null,
      numbers: null,
      pageCount: null,
    },
    readingDirection: null,
    bookmarkedPages: null,
    damage: null,
    secondsPerPage: null,
    isInLibrary: true,
  };

  const standIn = standInOpenedBook(book);

  expect(standIn.next?.cover).toBeNull();
});

test("leaves no kind or number on a book opened in Screenshot mode or the books either side, so nothing names a real volume", () => {
  const id = bookIdIn("0190a3e4-0000-8000-8000-0000000000b2");
  if (id === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  const neighbour = (title: string, number: number): SeriesNeighbour => ({
    id,
    title,
    ownTitle: null,
    cover: null,
    reading: { state: "notStarted" },
    kind: "volume",
    numbers: { first: number, last: number },
    pageCount: null,
  });
  const book: OpenedBook = {
    id,
    title: "Hidden Story v04",
    series: SERIES,
    seriesNumber: 1,
    seriesTitle: "Hidden Story",
    pages: [],
    startPage: 0,
    reading: { state: "notStarted" },
    kind: "volume",
    numbers: { first: 4, last: 4 },
    position: 4,
    previous: neighbour("Hidden Story v03", 3),
    next: neighbour("Hidden Story v05", 5),
    readingDirection: null,
    bookmarkedPages: null,
    damage: null,
    secondsPerPage: null,
    isInLibrary: true,
  };

  const standIn = standInOpenedBook(book);

  expect(
    [standIn, standIn.previous, standIn.next].map((shown) => [
      shown?.kind,
      shown?.numbers,
    ]),
  ).toEqual([
    [null, null],
    [null, null],
    [null, null],
  ]);
});

test("hides a volume's folder, its cover and the chapter to go on with behind stand-ins", () => {
  const volume: SeriesVolume = {
    volume: 3,
    folder: "Volume 03",
    cover: "thumb/v1/0190a3e4-0000-8000-8000-0000000000b3/1/1" as CoverPath,
    bookCount: 8,
    readCount: 2,
    firstPosition: 5,
    pageCount: 186,
    upNext: seriesBook(9),
  };

  const standIn = standInVolume(volume);

  expect(standIn).toEqual({
    ...volume,
    folder: folderStandIn("Volume 03"),
    cover: null,
    upNext: { ...seriesBook(9), title: "Book 9" },
  });
});

test("names a book's place by its series' stand-in and an unnumbered book, since its place in the series is unknown, keeping its ids", () => {
  const book = bookIdIn("0190a3e4-0000-8000-8000-0000000000b1");
  if (book === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  const place = {
    id: book,
    title: "Sample Series 01 v02",
    kind: null,
    numbers: null,
    series: SERIES,
    seriesNumber: 1,
    seriesTitle: "Sample Series 01",
    isInLibrary: true,
  };

  const named = standInBookPlace(place);

  expect(named.seriesTitle).toBe(
    standInLook({ id: SERIES, localNumber: 1, title: "", cover: null }).title,
  );
  expect(named.title).toBe(`${named.seriesTitle} · Book`);
  expect([named.id, named.series, named.isInLibrary]).toEqual([
    book,
    SERIES,
    true,
  ]);
});

const LIBRARY_NUMBER = 7;
const OTHER_SERIES = "0190a3e4-0000-8000-8000-0000000000f9" as SeriesId;

function openedAt(position: number): OpenedBook {
  const id = bookIdIn("0190a3e4-0000-8000-8000-0000000000b4");
  if (id === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  const neighbour = (title: string): SeriesNeighbour => ({
    id,
    title,
    ownTitle: null,
    cover: null,
    reading: { state: "notStarted" },
    kind: "volume",
    numbers: { first: 1, last: 1 },
    pageCount: null,
  });
  return {
    id,
    title: "Hidden Story v04",
    series: SERIES,
    seriesNumber: LIBRARY_NUMBER,
    seriesTitle: "Hidden Story",
    pages: [],
    startPage: 0,
    reading: { state: "notStarted" },
    kind: "volume",
    numbers: { first: position, last: position },
    position,
    previous: neighbour("Hidden Story v03"),
    next: neighbour("Hidden Story v05"),
    readingDirection: null,
    bookmarkedPages: null,
    damage: null,
    secondsPerPage: null,
    isInLibrary: true,
  };
}

function chapterHit(): ChapterHit {
  const book = bookIdIn("0190a3e4-0000-8000-8000-0000000000b4");
  if (book === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  return {
    series: SERIES,
    seriesNumber: LIBRARY_NUMBER,
    seriesTitle: "Hidden Story",
    book,
    position: 4,
    title: "The Lighthouse Chapter",
    matchedIn: "fileName",
    volume: null,
    file: { kind: "present" },
    cover: null,
    isAdult: false,
  };
}

test("numbers a series by the number the library keeps for its id, whatever its place in the library", () => {
  const named = [SERIES, OTHER_SERIES].map(
    (id) =>
      standInLook({ id, localNumber: LIBRARY_NUMBER, title: "", cover: null })
        .title,
  );

  expect(named).toEqual(["Series 07", "Series 03"]);
});

test("names a series the same in the library, History, search, its page, the reader and a book's place", () => {
  const library = standInLook({
    id: SERIES,
    localNumber: LIBRARY_NUMBER,
    title: "Hidden Story",
    cover: null,
  }).title;
  const book = openedAt(4);

  const everywhere = [
    standInHistoryEntry({ ...readEntry(), seriesNumber: LIBRARY_NUMBER })
      .seriesTitle,
    standInChapterHit(chapterHit()).seriesTitle,
    standInOverview({ ...overview(), localNumber: LIBRARY_NUMBER }).title,
    standInOpenedBook(book).seriesTitle,
    standInBookPlace({
      id: book.id,
      title: book.title,
      kind: null,
      numbers: null,
      series: SERIES,
      seriesNumber: LIBRARY_NUMBER,
      seriesTitle: book.seriesTitle,
      isInLibrary: true,
    }).seriesTitle,
  ];

  expect(everywhere).toEqual(Array.from({ length: 5 }, () => library));
});

test("names the open book and the books either side by their place alone, as Jump to a book and History name them", () => {
  const book = openedAt(4);

  const standIn = standInOpenedBook(book);

  expect([
    standIn.title,
    standIn.previous?.title,
    standIn.next?.title,
    standInHistoryEntry(readEntry()).bookTitle,
    standInBook(seriesBook(4)).title,
    standInChapterHit(chapterHit()).title,
  ]).toEqual(["Book 4", "Book 3", "Book 5", "Book 4", "Book 4", "Book 4"]);
});

test("names a chapter a search found by its series alone, so no real volume number shows", () => {
  const named = standInChapterHit({ ...chapterHit(), volume: 3 });

  expect(chapterBookLine(named.seriesTitle, named.volume)).toBe(
    named.seriesTitle,
  );
});

const OUTSIDE_THE_LIBRARY = 0;

test("names the series of a file opened from outside the library without a number", () => {
  const named = standInLook({
    id: SERIES,
    localNumber: OUTSIDE_THE_LIBRARY,
    title: "Hidden Story",
    cover: null,
  }).title;

  expect(named).toBe("Series");
});

test("names an outside file's series without a number in the reader and on its place", () => {
  const book = { ...openedAt(4), seriesNumber: OUTSIDE_THE_LIBRARY };

  const opened = standInOpenedBook(book);
  const place = standInBookPlace({
    id: book.id,
    title: book.title,
    kind: null,
    numbers: null,
    series: SERIES,
    seriesNumber: OUTSIDE_THE_LIBRARY,
    seriesTitle: book.seriesTitle,
    isInLibrary: false,
  });

  expect([opened.seriesTitle, place.seriesTitle, place.title]).toEqual([
    "Series",
    "Series",
    "Series · Book",
  ]);
});

test("names a run of books by the numbers their covers show", () => {
  expect([
    bookRunStandIn({ first: 3, last: 14 }),
    bookRunStandIn({ first: 3, last: 3 }),
  ]).toEqual(["Books 3–14", "Book 3"]);
});

test("gives missing books the stand-in's word with no number, since theirs would repeat a cover's", () => {
  expect([
    missingBooksStandIn({ first: 3, last: 3 }),
    missingBooksStandIn({ first: 5, last: 6 }),
  ]).toEqual([
    { title: "Book", label: "1 book is not in the folder" },
    { title: "Books", label: "2 books are not in the folder" },
  ]);
});

test("names a volume of chapters by its number, or by its chapters' places in Screenshot mode", () => {
  const volume = { volume: 7, firstPosition: 3, bookCount: 12 };

  expect([
    shownVolumeName(volume, false),
    shownVolumeName(volume, true),
    shownVolumeName({ ...volume, bookCount: 1 }, true),
  ]).toEqual(["Volume 7", "Books 3–14", "Book 3"]);
});
