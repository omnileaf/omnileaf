import { expect, test } from "vitest";

import type { SampleReading } from "./sample-library.ts";
import { SampleReadingProgress } from "./sample-reading.ts";

const BOOK = "book";
const LONG_BOOK_PAGES = 192;
const LONG_LAST_PAGE = LONG_BOOK_PAGES - 1;
const PAGED_BACK_BOOK_PAGES = 20;
const PAGED_BACK_LAST_PAGE = PAGED_BACK_BOOK_PAGES - 1;
const PAGE_LEFT_ON = 9;
const READ: SampleReading = { state: "read" };
const NOT_STARTED: SampleReading = { state: "notStarted" };

type Step =
  | { readonly kind: "open" }
  | { readonly kind: "pageBackInto" }
  | { readonly kind: "show"; readonly page: number }
  | { readonly kind: "turnPastEnd" }
  | { readonly kind: "close" }
  | { readonly kind: "markRead" }
  | { readonly kind: "markUnread" };

const OPEN: Step = { kind: "open" };
const PAGE_BACK_INTO: Step = { kind: "pageBackInto" };
const TURN_PAST_END: Step = { kind: "turnPastEnd" };
const CLOSE: Step = { kind: "close" };
const MARK_READ: Step = { kind: "markRead" };
const MARK_UNREAD: Step = { kind: "markUnread" };

function show(page: number): Step {
  return { kind: "show", page };
}

function startedOn(pageFromOne: number): SampleReading {
  return { state: "started", page: pageFromOne };
}

function pagesFrom(first: number, last: number, step = 1): number[] {
  return Array.from(
    { length: Math.floor((last - first) / step) + 1 },
    (_, index) => first + index * step,
  );
}

const LEFT_ON_PAGE_TEN = [OPEN, show(PAGE_LEFT_ON), CLOSE];
const READ_TO_THE_END_THEN_MARKED_UNREAD = [
  OPEN,
  show(PAGED_BACK_LAST_PAGE),
  CLOSE,
  MARK_UNREAD,
];

const CASES_SHARED_WITH_THE_CORE: readonly {
  readonly name: string;
  readonly pages: number;
  readonly steps: readonly Step[];
  readonly reading: SampleReading;
}[] = [
  {
    name: "paged-back-into-then-forward",
    pages: PAGED_BACK_BOOK_PAGES,
    steps: [...LEFT_ON_PAGE_TEN, PAGE_BACK_INTO, TURN_PAST_END, CLOSE],
    reading: startedOn(PAGE_LEFT_ON + 1),
  },
  {
    name: "paged-back-into-then-a-page-back",
    pages: PAGED_BACK_BOOK_PAGES,
    steps: [
      ...LEFT_ON_PAGE_TEN,
      PAGE_BACK_INTO,
      show(PAGED_BACK_LAST_PAGE - 1),
      CLOSE,
    ],
    reading: startedOn(PAGED_BACK_LAST_PAGE),
  },
  {
    name: "marked-unread-and-opened-again",
    pages: PAGED_BACK_BOOK_PAGES,
    steps: [...READ_TO_THE_END_THEN_MARKED_UNREAD, OPEN, CLOSE],
    reading: startedOn(PAGED_BACK_BOOK_PAGES),
  },
  {
    name: "marked-unread-opened-again-and-turned-forward",
    pages: PAGED_BACK_BOOK_PAGES,
    steps: [...READ_TO_THE_END_THEN_MARKED_UNREAD, OPEN, TURN_PAST_END, CLOSE],
    reading: READ,
  },
  {
    name: "one-page-opened-and-closed",
    pages: 1,
    steps: [OPEN, CLOSE],
    reading: READ,
  },
  {
    name: "one-page-marked-unread-and-opened-again",
    pages: 1,
    steps: [OPEN, CLOSE, MARK_UNREAD, OPEN, CLOSE],
    reading: startedOn(1),
  },
  {
    name: "one-page-marked-unread-opened-again-and-turned-forward",
    pages: 1,
    steps: [OPEN, CLOSE, MARK_UNREAD, OPEN, TURN_PAST_END, CLOSE],
    reading: READ,
  },
  {
    name: "two-pages-opened-and-closed",
    pages: 2,
    steps: [OPEN, CLOSE],
    reading: NOT_STARTED,
  },
  {
    name: "spreads-ending-on-a-pair",
    pages: 5,
    steps: [OPEN, show(1), show(4), CLOSE],
    reading: READ,
  },
  {
    name: "spreads-ending-on-a-single-page",
    pages: 4,
    steps: [OPEN, show(1), show(3), CLOSE],
    reading: READ,
  },
  {
    name: "long-book-second-to-last",
    pages: LONG_BOOK_PAGES,
    steps: [OPEN, show(LONG_LAST_PAGE - 1), CLOSE],
    reading: startedOn(LONG_LAST_PAGE),
  },
  {
    name: "long-book-read-to-the-end",
    pages: LONG_BOOK_PAGES,
    steps: [OPEN, ...pagesFrom(1, LONG_LAST_PAGE).map(show), CLOSE],
    reading: READ,
  },
  {
    name: "long-book-back-from-last",
    pages: LONG_BOOK_PAGES,
    steps: [OPEN, show(LONG_LAST_PAGE), show(LONG_LAST_PAGE - 1), CLOSE],
    reading: startedOn(LONG_LAST_PAGE),
  },
  {
    name: "long-strip",
    pages: LONG_BOOK_PAGES,
    steps: [
      OPEN,
      ...pagesFrom(3, LONG_LAST_PAGE - 1, 3).map(show),
      show(LONG_LAST_PAGE),
      CLOSE,
    ],
    reading: READ,
  },
];

function startPageOf(reading: SampleReading): number {
  return reading.state === "started" ? reading.page - 1 : 0;
}

function readThrough(
  pages: number,
  steps: readonly Step[],
  from: SampleReading = NOT_STARTED,
): SampleReading {
  const progress = new SampleReadingProgress();
  let reading = from;
  for (const step of steps) {
    const kept = ((): SampleReading | undefined => {
      switch (step.kind) {
        case "open":
          return progress.restored(BOOK, startPageOf(reading), "opened", {
            pageCount: pages,
            reading,
          });
        case "pageBackInto":
          return progress.restored(BOOK, pages - 1, "pagedBackInto", {
            pageCount: pages,
            reading,
          });
        case "show":
          return progress.shown(BOOK, step.page, pages);
        case "turnPastEnd":
          return progress.turnedPastEnd(BOOK, pages);
        case "close":
          progress.closed(BOOK);
          return undefined;
        case "markRead":
          return progress.markedRead(BOOK, reading);
        case "markUnread":
          return reading.state === "read"
            ? (progress.markedUnread(BOOK) ?? NOT_STARTED)
            : undefined;
      }
    })();
    reading = kept ?? reading;
  }
  return reading;
}

test("keeps reading as the core keeps it, case by case", () => {
  const read = CASES_SHARED_WITH_THE_CORE.map(({ name, pages, steps }) => ({
    name,
    reading: readThrough(pages, steps),
  }));

  expect(read).toEqual(
    CASES_SHARED_WITH_THE_CORE.map(({ name, reading }) => ({ name, reading })),
  );
});

const STARTED_ON_PAGE_ELEVEN = startedOn(11);

const CASES_OF_MARKING: readonly {
  readonly name: string;
  readonly steps: readonly Step[];
  readonly reading: SampleReading;
}[] = [
  {
    name: "marked read, read back to page 3, then marked unread",
    steps: [MARK_READ, OPEN, show(2), CLOSE, MARK_UNREAD],
    reading: startedOn(3),
  },
  {
    name: "marked read, read to its last page, then marked unread",
    steps: [MARK_READ, OPEN, show(PAGED_BACK_LAST_PAGE), CLOSE, MARK_UNREAD],
    reading: startedOn(PAGED_BACK_BOOK_PAGES),
  },
  {
    name: "marked read, then marked unread",
    steps: [MARK_READ, MARK_UNREAD],
    reading: STARTED_ON_PAGE_ELEVEN,
  },
  {
    name: "marked unread while started, never marked read",
    steps: [MARK_UNREAD],
    reading: STARTED_ON_PAGE_ELEVEN,
  },
];

test("keeps a started book's last place across marks as the core does", () => {
  const read = CASES_OF_MARKING.map(({ name, steps }) => ({
    name,
    reading: readThrough(PAGED_BACK_BOOK_PAGES, steps, STARTED_ON_PAGE_ELEVEN),
  }));

  expect(read).toEqual(
    CASES_OF_MARKING.map(({ name, reading }) => ({ name, reading })),
  );
});
