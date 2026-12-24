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
  untilUnhurried,
} from "./deep-library.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesOrAMomentPassed,
  test,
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

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;
let reads = 0;
let isHolding = false;
let waiting: (() => void)[] = [];

function listed(filter: LibraryFilter): readonly WireSeries[] {
  return filter.started === "any"
    ? LIBRARY
    : LIBRARY.filter(({ localNumber }) => localNumber % 2 === 0);
}

async function answered(): Promise<void> {
  reads += 1;
  if (isHolding) {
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
      await answered();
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
  isHolding = false;
  waiting = [];
});

/** Lets a scan tell of one change, then answers only what was asked for before it. */
async function changeOnce(page: Page): Promise<void> {
  const askedBefore = waiting;
  waiting = [];
  await emitFakeEvent(page, "library-changed");
  for (const answer of askedBefore) {
    answer();
  }
  await framesOrAMomentPassed(page);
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
    isHolding = true;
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
