import { expect, test } from "vitest";

import type { HistoryEntry, HistoryPage } from "#lib/ipc/bindings.ts";

import {
  heldInPlace,
  historyPlaces,
  historyReadTo,
  stillListsAll,
} from "./held-history.ts";
import { readOn } from "./history-fixture.ts";

const YESTERDAY = 19;
const TODAY = 20;
const FIRST = readOn(1, 1, YESTERDAY, 300);
const OPENED = readOn(2, 2, YESTERDAY, 200);
const LAST = readOn(3, 3, YESTERDAY, 100);
const LEFT = [FIRST, OPENED, LAST];
const PLACES = historyPlaces(LEFT);

function booksOf(entries: readonly HistoryEntry[]) {
  return entries.map(({ book }) => book);
}

function pagesOf(...pages: readonly (readonly HistoryEntry[])[]) {
  let at = 0;
  return () => {
    const entries = [...(pages[at] ?? [])];
    at += 1;
    return Promise.resolve({
      entries,
      next: at < pages.length ? ("more" as HistoryPage["next"]) : null,
    });
  };
}

test("leaves a book just read on its row, saying how far it was read", () => {
  const readNow: HistoryEntry = {
    ...readOn(2, 2, TODAY, 900),
    readTo: { state: "page", page: 7, pageCount: 9 },
  };

  const shown = heldInPlace([readNow, FIRST, LAST], PLACES);

  expect(booksOf(shown)).toEqual(booksOf(LEFT));
  expect(shown[1]).toEqual({
    ...OPENED,
    readTo: { state: "page", page: 7, pageCount: 9 },
  });
});

test("puts a book new to History where it was read, and leaves out one that went", () => {
  const added = readOn(4, 4, TODAY, 950);

  const shown = heldInPlace([added, FIRST, LAST], PLACES);

  expect(booksOf(shown)).toEqual(booksOf([added, FIRST, LAST]));
});

test("adds the next book of a series read the same day at that series' own row", () => {
  const next = readOn(5, 2, YESTERDAY, 950);

  const shown = heldInPlace([next, FIRST, OPENED, LAST], PLACES);

  expect(booksOf(shown)).toEqual(booksOf([FIRST, next, OPENED, LAST]));
});

test("keeps the places held before when History is left again", () => {
  const readNow = readOn(2, 2, TODAY, 900);
  const added = readOn(4, 4, TODAY, 950);
  const now = [added, readNow, FIRST, LAST];

  const shown = heldInPlace(now, historyPlaces(now, PLACES));

  expect(booksOf(shown)).toEqual(booksOf([added, ...LEFT]));
});

test("says at once how far the books left were read", () => {
  const onPage: HistoryEntry = {
    ...OPENED,
    readTo: { state: "page", page: 2, pageCount: 9 },
    reading: { state: "started", page: 2 },
  };

  expect(
    historyReadTo([FIRST, onPage], new Map([[onPage.book, { state: "read" }]])),
  ).toEqual([
    FIRST,
    { ...onPage, readTo: { state: "end" }, reading: { state: "read" } },
  ]);
  expect(
    historyReadTo(
      [onPage],
      new Map([[onPage.book, { state: "started", page: 5 }]]),
    ),
  ).toEqual([
    {
      ...onPage,
      readTo: { state: "page", page: 5, pageCount: 9 },
      reading: { state: "started", page: 5 },
    },
  ]);
});

test.each([
  {
    change: "one was read again",
    read: pagesOf([readOn(2, 2, TODAY, 900), FIRST], [LAST]),
    isListed: true,
  },
  {
    change: "one went",
    read: pagesOf([FIRST, LAST]),
    isListed: false,
  },
  {
    change: "it can't be read",
    read: () => Promise.resolve(undefined),
    isListed: false,
  },
])("tells whether every book is still listed once $change", async (now) => {
  expect(await stillListsAll(LEFT, now.read)).toBe(now.isListed);
});

test("reads back no further than the oldest book left", async () => {
  let pagesRead = 0;
  const older = readOn(9, 9, YESTERDAY - 1, 50);

  await stillListsAll(LEFT, () => {
    pagesRead += 1;
    return Promise.resolve({
      entries: [older],
      next: "more" as HistoryPage["next"],
    });
  });

  expect(pagesRead).toBe(1);
});
