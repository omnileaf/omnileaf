import { expect, test } from "vitest";

import { type LeavingBook, readingLeft } from "./reading-left";

const PAGES = 30;
const LAST = PAGES - 1;
const UNREAD = { state: "notStarted" } as const;
const READ = { state: "read" } as const;

function leaving({
  report = {},
  ...change
}: Partial<Omit<LeavingBook, "report">> & {
  report?: Partial<LeavingBook["report"]>;
}) {
  return readingLeft({
    openedAs: UNREAD,
    arrival: "opened",
    pageCount: PAGES,
    isMarkedRead: false,
    ...change,
    report: {
      lastPage: 0,
      hasTurnedPage: false,
      hasTurnedPastEnd: false,
      ...report,
    },
  });
}

test("goes on from the page turned to, counting from one", () => {
  expect(leaving({ report: { lastPage: 4, hasTurnedPage: true } })).toEqual({
    state: "started",
    page: 5,
  });
});

test("is read once its last page was turned to", () => {
  expect(leaving({ report: { lastPage: LAST, hasTurnedPage: true } })).toEqual(
    READ,
  );
});

test("changes nothing when no page was turned", () => {
  expect(leaving({})).toBeUndefined();
});

test("is read when its only page was opened, but not when paged back into", () => {
  const onLastPage = { report: { lastPage: LAST } };

  expect([
    leaving(onLastPage),
    leaving({ ...onLastPage, arrival: "pagedBackInto" }),
  ]).toEqual([READ, undefined]);
});

test("is read when left on its last page and turned past, having been opened there", () => {
  const openedAs = { state: "started", page: PAGES } as const;

  expect([
    leaving({ openedAs, report: { lastPage: LAST } }),
    leaving({ openedAs, report: { lastPage: LAST, hasTurnedPastEnd: true } }),
  ]).toEqual([undefined, READ]);
});

test("is read once marked so, wherever it was left", () => {
  expect(leaving({ isMarkedRead: true })).toEqual(READ);
});
