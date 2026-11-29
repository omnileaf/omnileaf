import { expect, test } from "vitest";

import type { SampleReading } from "./sample-library.ts";
import { readingRestoredOn, readingShownOn } from "./sample-reading.ts";

const LONG_BOOK_PAGES = 192;
const LONG_LAST_PAGE = LONG_BOOK_PAGES - 1;
const READ: SampleReading = { state: "read" };
const NOT_STARTED: SampleReading = { state: "notStarted" };

function startedOn(pageFromOne: number): SampleReading {
  return { state: "started", page: pageFromOne };
}

function pagesFrom(first: number, last: number, step = 1): number[] {
  return Array.from(
    { length: Math.floor((last - first) / step) + 1 },
    (_, index) => first + index * step,
  );
}

const CASES_SHARED_WITH_THE_CORE: readonly {
  readonly name: string;
  readonly pages: number;
  readonly shownAfterTheFirst: readonly number[];
  readonly reading: SampleReading;
}[] = [
  { name: "one-page", pages: 1, shownAfterTheFirst: [], reading: READ },
  {
    name: "two-pages-first",
    pages: 2,
    shownAfterTheFirst: [],
    reading: NOT_STARTED,
  },
  {
    name: "two-pages-second",
    pages: 2,
    shownAfterTheFirst: [1],
    reading: READ,
  },
  {
    name: "long-second-to-last",
    pages: LONG_BOOK_PAGES,
    shownAfterTheFirst: [LONG_LAST_PAGE - 1],
    reading: startedOn(LONG_LAST_PAGE),
  },
  {
    name: "long-last",
    pages: LONG_BOOK_PAGES,
    shownAfterTheFirst: [LONG_LAST_PAGE],
    reading: READ,
  },
  {
    name: "long-back-from-last",
    pages: LONG_BOOK_PAGES,
    shownAfterTheFirst: [LONG_LAST_PAGE, LONG_LAST_PAGE - 1],
    reading: startedOn(LONG_LAST_PAGE),
  },
  {
    name: "spreads-ending-single",
    pages: LONG_BOOK_PAGES,
    shownAfterTheFirst: [
      ...pagesFrom(1, LONG_LAST_PAGE - 1, 2),
      LONG_LAST_PAGE,
    ],
    reading: READ,
  },
  {
    name: "long-strip",
    pages: LONG_BOOK_PAGES,
    shownAfterTheFirst: pagesFrom(1, LONG_LAST_PAGE),
    reading: READ,
  },
];

test.each(CASES_SHARED_WITH_THE_CORE)(
  "keeps the reading the core keeps: $name",
  ({ pages, shownAfterTheFirst, reading }) => {
    const restored = readingRestoredOn(0, pages, NOT_STARTED);

    const kept = shownAfterTheFirst.reduce(
      (_, page) => readingShownOn(page, pages),
      restored,
    );

    expect(kept).toEqual(reading);
  },
);
