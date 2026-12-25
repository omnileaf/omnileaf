import { expect, test } from "vitest";

import type { BookReading, SeriesOverview } from "#lib/ipc/bindings.ts";

import {
  type ReadOverview,
  SeriesReturn,
  type SeriesScreen,
} from "./series-return";
import { SeriesView } from "./series-view.svelte";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a4" as SeriesOverview["id"];
const ANOTHER_SERIES = "0190a3e4-0000-8000-8000-0000000000a5";
const BOOK = "0190a3e4-0000-8000-8000-0000000000b1";
const READ: BookReading = { state: "read" };
const OVERVIEW: SeriesOverview = {
  id: SERIES,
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
const SCREEN: SeriesScreen = {
  shown: { kind: "found", overview: OVERVIEW, chapterVolumes: [] },
  books: undefined,
  view: new SeriesView(),
  foundBook: undefined,
  adultTreatment: undefined,
  keepsDetailEdits: false,
  keepsLabels: true,
};

function leftForABook(): SeriesReturn {
  const series = new SeriesReturn();
  series.keep(SCREEN);
  return series;
}

test("hands the series left for a book back when history goes back to it, with how far each book was read", () => {
  const series = leftForABook();
  series.bookLeft(BOOK, READ);
  series.bookLeft(ANOTHER_SERIES, undefined);

  expect(series.take("popstate", SERIES)).toEqual({
    ...SCREEN,
    booksLeft: new Map([[BOOK, READ]]),
  });
});

test("has nothing for a series opened afresh, nor for a way back after that", () => {
  const series = leftForABook();

  const taken = [series.take("link", SERIES), series.take("popstate", SERIES)];

  expect(taken).toEqual([undefined, undefined]);
});

test("has nothing for another series than the one left", () => {
  expect(leftForABook().take("popstate", ANOTHER_SERIES)).toBeUndefined();
});

test.each<{ change: string; now: ReadOverview; isKept: boolean }>([
  {
    change: "a book was read",
    now: () => Promise.resolve({ ...OVERVIEW, readCount: 3 }),
    isKept: true,
  },
  {
    change: "the series went",
    now: () => Promise.resolve(undefined),
    isKept: false,
  },
  {
    change: "its books changed",
    now: () => Promise.resolve({ ...OVERVIEW, bookCount: 7 }),
    isKept: false,
  },
])("keeps the series: $isKept, once $change", async ({ now, isKept }) => {
  const series = leftForABook();

  await series.forgetIfChanged(now);

  expect(series.take("popstate", SERIES) !== undefined).toBe(isKept);
});
