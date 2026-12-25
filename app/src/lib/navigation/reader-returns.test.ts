import { expect, test } from "vitest";

import { historyPlaces } from "#lib/history/held-history.ts";
import { readOn } from "#lib/history/history-fixture.ts";
import type {
  LibrarySearch,
  SeriesOverview,
  SeriesVolume,
} from "#lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
import { SeriesView } from "#lib/series/series-view.svelte.ts";

import { ReaderReturns, readerReturnsFor } from "./reader-returns.ts";

type Reads = Parameters<ReaderReturns["forgetIfChanged"]>[0];

const KEY = "/left";
const ENTRY = readOn(1, 1, 20, 100);
const VOLUME: SeriesVolume = {
  volume: 2,
  folder: null,
  cover: null,
  bookCount: 8,
  readCount: 0,
  pageCount: null,
  firstPosition: 1,
  upNext: null,
};
const OVERVIEW: SeriesOverview = {
  id: ENTRY.series,
  localNumber: 4,
  title: "Sample Series 04",
  year: null,
  bookCount: 8,
  readCount: 2,
  bookmarkCount: 0,
  connection: { kind: "connected" },
  cover: null,
  folder: null,
  folderPath: [],
  upNext: null,
  format: null,
  creators: [],
  summary: null,
  tags: [],
  related: [],
  secondsLeft: null,
  sections: [],
  volumesRead: null,
  missingVolumes: [],
  lastVolume: null,
};
const SEARCH: LibrarySearch = {
  text: "stage",
  filter: NEW_LIBRARY_LISTING.filter,
};

function ok<Data>(data: Data) {
  return Promise.resolve({ status: "ok" as const, data });
}

const FAILED = {
  status: "error" as const,
  error: { code: "internal" as const, message: "the disk is away" },
};

const AS_LEFT: Reads = {
  seriesOverview: () => Promise.resolve(FAILED),
  seriesVolume: () => ok(VOLUME),
  readingHistory: () => ok({ entries: [ENTRY], next: null }),
  librarySearchCount: () => ok(3),
  librarySearchChapters: () => ok({ hits: [], next: null, count: 5 }),
};

function leftForABook(): ReaderReturns {
  const returns = new ReaderReturns();
  returns.volume.keep(KEY, {
    overview: OVERVIEW,
    volume: VOLUME,
    books: { listing: "kept", shown: "all", pages: { items: [], next: null } },
    chosen: {},
    view: new SeriesView(),
    foundBook: undefined,
  });
  returns.history.keep(KEY, {
    matching: "",
    isSearching: false,
    pages: { items: [ENTRY], next: null },
    places: historyPlaces([ENTRY]),
  });
  returns.search.keep(KEY, {
    asked: { text: SEARCH.text, conditions: [], scope: "everything" },
    search: SEARCH,
    answer: {
      series: { items: [], next: null },
      count: 3,
      chapters: { pages: { items: [], next: null }, total: 5 },
    },
    showsEveryChapter: true,
    activeKey: undefined,
    adultContent: undefined,
    view: undefined,
  });
  return returns;
}

function keptIn(returns: ReaderReturns) {
  const search = returns.search.take("popstate", KEY)?.screen;
  return [
    ...(["volume", "history"] as const).filter(
      (list) => returns[list].take("popstate", KEY) !== undefined,
    ),
    ...(search === undefined ? [] : ["words"]),
    ...(search?.answer === undefined ? [] : ["found"]),
  ];
}

test.each<{ change: string; now: Partial<Reads>; kept: readonly string[] }>([
  {
    change: "a book was read",
    now: {
      seriesVolume: () => ok({ ...VOLUME, readCount: 1 }),
      readingHistory: () =>
        ok({
          entries: [readOn(2, 2, 21, 300), readOn(1, 1, 21, 200)],
          next: null,
        }),
    },
    kept: ["volume", "history", "words", "found"],
  },
  {
    change: "the volume went",
    now: { seriesVolume: () => ok(null) },
    kept: ["history", "words", "found"],
  },
  {
    change: "the volume holds other chapters",
    now: { seriesVolume: () => ok({ ...VOLUME, bookCount: 7 }) },
    kept: ["history", "words", "found"],
  },
  {
    change: "a book left History",
    now: { readingHistory: () => ok({ entries: [], next: null }) },
    kept: ["volume", "words", "found"],
  },
  {
    change: "fewer series match",
    now: { librarySearchCount: () => ok(2) },
    kept: ["volume", "history", "words"],
  },
  {
    change: "fewer chapters match",
    now: {
      librarySearchChapters: () => ok({ hits: [], next: null, count: 4 }),
    },
    kept: ["volume", "history", "words"],
  },
  {
    change: "nothing can be read",
    now: {
      seriesVolume: () => Promise.resolve(FAILED),
      readingHistory: () => Promise.reject(new Error("the disk is away")),
      librarySearchCount: () => Promise.resolve(FAILED),
    },
    kept: ["words"],
  },
])("keeps $kept once $change", async ({ now, kept }) => {
  const returns = leftForABook();

  await returns.forgetIfChanged({ ...AS_LEFT, ...now });

  expect(keptIn(returns)).toEqual(kept);
});

test("keeps the words of a search but not what they found once a series' details were edited", () => {
  const returns = leftForABook();

  returns.forgetFound();

  expect(keptIn(returns)).toEqual(["volume", "history", "words"]);
});

test.each([
  { isSearchBehind: true, kept: ["words", "found"] },
  { isSearchBehind: false, kept: [] },
])(
  "keeps $kept on another screen, with Search behind it: $isSearchBehind",
  ({ isSearchBehind, kept }) => {
    const returns = leftForABook();

    returns.arrived({ isSearchBehind });

    expect(keptIn(returns)).toEqual(kept);
  },
);

test("keeps the ways back of each document apart", () => {
  const other = document.implementation.createHTMLDocument();

  expect(readerReturnsFor(document)).toBe(readerReturnsFor(document));
  expect(readerReturnsFor(other)).not.toBe(readerReturnsFor(document));
});

test("keeps no list once Screenshot mode turned on or off", () => {
  const returns = leftForABook();

  returns.forgetLists();

  expect(keptIn(returns)).toEqual([]);
});
