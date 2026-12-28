import type { Page } from "@playwright/test";

import {
  type LibraryFilter,
  type LibraryListing,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  expectListed,
  openLibrary,
  pickReadState,
  scrollToTop,
  tile,
  untilUnhurried,
} from "./deep-library.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesOrAMomentPassed,
  test,
  viewportOf,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import {
  pagedSeries,
  sampleSeries,
  type WireSeries,
} from "./series-catalog.ts";

const LIBRARY = sampleSeries(3000);
const DEEP = 2500;
const CHANGES = 12;
const CHANGES_UNTIL_LISTED = 3;
const MOST_READS = CHANGES + 2;
const READ_FROM = 1500;
const READ_ON_TO = 1900;

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;
let reads = 0;
let held: "nothing" | "rereads" | "everything" = "nothing";
let waiting: (() => void)[] = [];

function listed(filter: LibraryFilter): readonly WireSeries[] {
  return filter.started === "any"
    ? LIBRARY
    : LIBRARY.filter(({ localNumber }) => localNumber % 2 === 0);
}

async function answered(isReread = false): Promise<void> {
  reads += 1;
  if (held === "everything" || (held === "rereads" && isReread)) {
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
    });
  }
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: async (after, listing) => {
      await answered();
      return pagedSeries(() => listed(listing.filter))(after, listing);
    },
    librarySeriesPlace: async (_section, series, listing) => {
      await answered();
      return listed(listing.filter).filter(({ id }) => id < series).length;
    },
    librarySeriesThrough: async (_section, rows, listing) => {
      await answered(true);
      const all = listed(listing.filter);
      return {
        series: all.slice(0, rows),
        next: rows < all.length ? String(rows) : null,
      };
    },
    librarySeriesCount: (filter) => listed(filter).length,
    libraryListing: () => storedListing,
    setLibraryListing: (listing) => {
      storedListing = listing;
      return null;
    },
  } satisfies FakeBackend,
});

test.beforeEach(() => {
  storedListing = NEW_LIBRARY_LISTING;
  reads = 0;
  held = "nothing";
  waiting = [];
});

function takeWaiting(): readonly (() => void)[] {
  const asked = waiting;
  waiting = [];
  return asked;
}

function answer(asked: readonly (() => void)[]): void {
  for (const answerOne of asked) {
    answerOne();
  }
}

/** Lets a scan tell of one change, then answers only what was asked for before it. */
async function changeOnce(page: Page): Promise<void> {
  const askedBefore = takeWaiting();
  await emitFakeEvent(page, "library-changed");
  answer(askedBefore);
  await framesOrAMomentPassed(page);
}

/** Starts a slow read of the list for a change, then scrolls on past every row it asked for. */
async function readOnPastAReread(page: Page): Promise<void> {
  await openLibrary(page);
  await scrollToTop(page, READ_FROM);
  await untilUnhurried(page);
  held = "rereads";
  await emitFakeEvent(page, "library-changed");
  await expect.poll(() => waiting.length).toBeGreaterThan(0);
  await scrollToTop(page, READ_ON_TO);
  await untilUnhurried(page);
}

function drawnSetSize(page: Page): Promise<string | null | undefined> {
  return page
    .getByRole("main")
    .evaluate((main) =>
      main.querySelector("li[aria-posinset]")?.getAttribute("aria-setsize"),
    );
}

test(
  "lists a deep library under a new filter though a scan changes it all the while",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await scrollToTop(page, DEEP);
    await untilUnhurried(page);
    held = "everything";
    reads = 0;
    await pickReadState(page, "Unread");
    await expect.poll(() => waiting.length).toBeGreaterThan(0);

    const shownAfter: (string | null | undefined)[] = [];
    const firstDrawn: boolean[] = [];
    for (let change = 0; change < CHANGES; change += 1) {
      await changeOnce(page);
      shownAfter.push(await drawnSetSize(page));
      firstDrawn.push(await isUnreadOnly(page));
    }

    expect(firstDrawn.indexOf(true)).toBeGreaterThanOrEqual(0);
    expect(firstDrawn.indexOf(true)).toBeLessThan(CHANGES_UNTIL_LISTED);
    expect(shownAfter.at(-1)).toBe(String(LIBRARY.length / 2));
    expect(reads).toBeLessThanOrEqual(MOST_READS);
  },
);

/** Whether every cover drawn is of a series the filter lets through. */
function isUnreadOnly(page: Page): Promise<boolean> {
  return page
    .getByRole("main")
    .evaluate((main) =>
      [...main.querySelectorAll<HTMLElement>("[data-series-id]")].every(
        ({ dataset }) => Number(dataset.seriesId?.slice(-12)) % 2 === 0,
      ),
    );
}

test(
  "reads a deep library again in one request for each change of a scan",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await scrollToTop(page, DEEP);
    await expectListed(page, LIBRARY.length);
    await framesOrAMomentPassed(page);
    reads = 0;

    for (let change = 0; change < CHANGES; change += 1) {
      await changeOnce(page);
    }

    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(MOST_READS);
  },
);

test(
  "keeps the covers scrolled on to while each change of a scan is slow to read",
  { tag: "@native" },
  async ({ page }) => {
    await readOnPastAReread(page);

    const isShownAfter: boolean[] = [];
    for (let change = 0; change < CHANGES; change += 1) {
      await changeOnce(page);
      isShownAfter.push(await tile(page, READ_ON_TO).isVisible());
    }

    expect(isShownAfter).toEqual(Array.from({ length: CHANGES }, () => true));
  },
);

test(
  "keeps the place of a turned window once a read from before it scrolled on answers",
  { tag: "@native" },
  async ({ page }) => {
    await readOnPastAReread(page);
    const { width, height } = viewportOf(page);
    await page.setViewportSize({ width: height, height: width });
    await framesOrAMomentPassed(page);
    await expect(tile(page, READ_ON_TO)).toBeInViewport();

    answer(takeWaiting());
    await framesOrAMomentPassed(page);
    await expectListed(page, LIBRARY.length);

    await expect(tile(page, READ_ON_TO)).toBeInViewport();
  },
);
