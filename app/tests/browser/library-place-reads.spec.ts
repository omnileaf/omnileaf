import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryFilter,
  type LibraryListing,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { COVER_MOVE } from "../../src/lib/library/cover-moves.ts";
import {
  NEW_LIBRARY_LISTING,
  NO_FILTER_CHOICES,
} from "../../src/lib/library/library-listing.ts";
import {
  type Anchor,
  bottomOfBars,
  closeFilterPanel,
  expectKept,
  expectKeptInSight,
  expectListed,
  filterPanel,
  idOf,
  openLibrary,
  pickReadState,
  pressInPlace,
  rowOf,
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
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import {
  pagedSeries,
  sampleSeries,
  type WireSeries,
} from "./series-catalog.ts";

const LIBRARY = sampleSeries(3000);
const DEEP = 2500;
const EVERY_NEXT = 10;
const IPC_MS = 5;

interface Asked {
  places: number;
  throughs: number[];
  pages: number;
}

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;
let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;
let asked: Asked = { places: 0, throughs: [], pages: 0 };
let heldReply: Promise<void> | undefined;
let isUnread: (number: number) => boolean;
let isInProgress: (number: number) => boolean;
let isBookmarked: (number: number) => boolean;

function letThrough(filter: LibraryFilter): readonly WireSeries[] {
  if (filter.finished === "only") {
    return [];
  }
  return LIBRARY.filter(({ localNumber: number }) => {
    const isRead =
      filter.started === "hide"
        ? isUnread(number)
        : filter.started === "any" || isInProgress(number);
    return isRead && (filter.bookmarked === "any" || isBookmarked(number));
  });
}

async function answered(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, IPC_MS));
  await heldReply;
}

const BACKEND = {
  ...DEFAULT_BACKEND,
  librarySeries: async (after, listing) => {
    asked.pages += 1;
    await answered();
    return pagedSeries(() => letThrough(listing.filter))(after, listing);
  },
  librarySeriesPlace: async (_section, series, listing) => {
    asked.places += 1;
    await answered();
    return letThrough(listing.filter).filter(({ id }) => id < series).length;
  },
  librarySeriesThrough: async (_section, rows, listing) => {
    asked.throughs.push(rows);
    await answered();
    const listed = letThrough(listing.filter);
    return {
      series: listed.slice(0, rows),
      next: rows < listed.length ? String(rows) : null,
    };
  },
  librarySeriesCount: (filter) => letThrough(filter).length,
  libraryFilterChoices: () => ({ ...NO_FILTER_CHOICES, keepsBookmarks: true }),
  libraryListing: () => storedListing,
  setLibraryListing: (listing) => {
    storedListing = listing;
    return null;
  },
  libraryView: () => storedView,
  setLibraryView: (view) => {
    storedView = view;
    return null;
  },
} satisfies FakeBackend;

test.use({ backend: BACKEND });

function noneAsked(): Asked {
  return { places: 0, throughs: [], pages: 0 };
}

test.beforeEach(() => {
  storedListing = NEW_LIBRARY_LISTING;
  storedView = DEFAULT_LIBRARY_VIEW;
  asked = noneAsked();
  heldReply = undefined;
  isUnread = (number) => number % 2 === 0;
  isInProgress = (number) => number % EVERY_NEXT === 0;
  isBookmarked = (number) => number % EVERY_NEXT === 0;
});

/** Reads from the series, `at` that place in the list now shown. */
async function readAt(
  page: Page,
  number: number,
  at = number,
): Promise<Anchor> {
  await scrollToTop(page, number, at);
  const row = await rowOf(page, number);
  const [first = number] = row.numbers;
  await untilUnhurried(page);
  asked = noneAsked();
  return { number: first, top: row.top };
}

/** Notes, on every frame, which series starts the row at a height of the screen, once for each time that changes. */
async function recordRowAt(
  page: Page,
  top: number,
): Promise<() => Promise<string[]>> {
  const record = await page.evaluateHandle((height) => {
    const seen: string[] = [];
    const bars = [
      ...document.querySelectorAll(
        "main > *, main [data-page-wrapper] [data-page-wrapper] > *",
      ),
    ].filter((bar) => getComputedStyle(bar).position === "sticky");
    const frame = (): void => {
      const inSight = Math.max(
        height,
        ...bars
          .map((bar) => bar.getBoundingClientRect())
          .filter((bar) => bar.top < innerHeight / 2)
          .map((bar) => bar.bottom),
      );
      const row = [
        ...document.querySelectorAll<HTMLElement>("main li[aria-posinset]"),
      ].find(
        (item) => Math.abs(item.getBoundingClientRect().top - inSight) <= 2,
      );
      const id =
        row?.querySelector<HTMLElement>("[data-series-id]")?.dataset.seriesId;
      const now = id === undefined ? "none" : String(Number(id.slice(-12)));
      if (seen.at(-1) !== now) {
        seen.push(now);
      }
      requestAnimationFrame(frame);
    };
    frame();
    return seen;
  }, top);
  return () => record.evaluate((seen) => seen);
}

async function pickBookmarked(page: Page, name: string): Promise<void> {
  const panel = filterPanel(page);
  const picker = panel.getByRole("combobox", { name: "Bookmarked" });
  const choice = panel
    .getByRole("group", { name: "Bookmarked" })
    .or(panel.getByRole("radiogroup", { name: "Bookmarked" }))
    .getByRole("radio", { name, exact: true });
  await expect(picker.or(choice).first()).toBeAttached();
  if ((await picker.count()) > 0) {
    await picker.selectOption({ label: name });
    return;
  }
  await pressInPlace(choice.first());
  await expect(choice.first()).toBeChecked();
}

async function expectAllAnswered(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => window.__omnileafFakeCommands?.().unanswered),
    )
    .toBe(0);
}

function listedNow(): number {
  return letThrough(storedListing.filter).length;
}

test(
  "asks once where the place is and reads the list once, and shows it in one step",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readAt(page, DEEP);
    isUnread = (number) => number === anchor.number || number % 2 === 0;
    const rows = await recordRowAt(page, anchor.top);

    await pickReadState(page, "Unread");
    await expectListed(page, listedNow());
    await expectKeptInSight(page, anchor);
    await framesOrAMomentPassed(page);

    expect(asked).toMatchObject({ places: 1, pages: 0 });
    expect(asked.throughs).toHaveLength(1);
    asked = noneAsked();

    await pickReadState(page, "Any");
    await expectListed(page, LIBRARY.length);
    await expectKeptInSight(page, anchor);
    await framesOrAMomentPassed(page);

    expect(asked).toMatchObject({ places: 1, pages: 0 });
    expect(asked.throughs).toHaveLength(1);
    const numbers = await rows();
    expect(numbers).not.toContain("none");
    expect(numbers.length).toBeLessThanOrEqual(3);
  },
);

test(
  "lands once at the next series left when a filter takes out the one looked at",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readAt(page, DEEP);
    const next = anchor.number + 7;
    isUnread = (number) => number < 1000 || number >= next;
    const rows = await recordRowAt(page, anchor.top);

    await pickReadState(page, "Unread");
    await expectListed(page, listedNow());
    await expectKeptInSight(page, { ...anchor, number: next });
    await framesOrAMomentPassed(page);

    expect(asked).toMatchObject({ places: 1, pages: 0 });
    expect(asked.throughs).toHaveLength(1);
    const numbers = await rows();
    expect(numbers).toHaveLength(2);
    expect(numbers[0]).toBe(String(anchor.number));
  },
);

test(
  "keeps a place deep in a long list when the filter before listed few",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await pickReadState(page, "In progress");
    await expectListed(page, LIBRARY.length / EVERY_NEXT);
    const anchor = await readAt(page, DEEP, DEEP / EVERY_NEXT);
    const rows = await recordRowAt(page, anchor.top);

    await pickReadState(page, "Unread");
    await expectListed(page, LIBRARY.length / 2);
    await expectKept(page, anchor);
    await framesOrAMomentPassed(page);

    expect(asked).toMatchObject({ places: 1, pages: 0 });
    expect(asked.throughs).toHaveLength(1);
    expect(await rows()).not.toContain("none");
    expect((await rows()).length).toBeLessThanOrEqual(2);
  },
);

test(
  "keeps the place through two filters that overlap, put on and taken off in turn",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await pickBookmarked(page, "Only");
    await expectListed(page, LIBRARY.length / EVERY_NEXT);
    const anchor = await readAt(page, DEEP, DEEP / EVERY_NEXT);

    await pickReadState(page, "Unread");
    await expect.poll(() => asked.throughs.length).toBe(1);
    await expectKept(page, anchor);
    await pickBookmarked(page, "Any");
    await expectListed(page, LIBRARY.length / 2);
    await expectKept(page, anchor);
    await framesOrAMomentPassed(page);

    expect(asked).toMatchObject({ places: 2, pages: 0 });
    expect(asked.throughs).toHaveLength(2);
  },
);

test(
  "still lands once when the library changes while a deep list is read",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await pickReadState(page, "In progress");
    await expectListed(page, LIBRARY.length / EVERY_NEXT);
    const anchor = await readAt(page, DEEP, DEEP / EVERY_NEXT);
    const rows = await recordRowAt(page, anchor.top);
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;

    await pickReadState(page, "Any");
    await expect.poll(() => asked.places).toBe(1);
    await emitFakeEvent(page, "library-changed");
    await framesOrAMomentPassed(page);
    expect(asked.places).toBe(1);
    reply.resolve(undefined);

    await expectListed(page, LIBRARY.length);
    await expect.poll(() => asked.places).toBe(2);
    await expectKept(page, anchor);
    await framesOrAMomentPassed(page);
    expect(asked.pages).toBe(0);
    expect((await rows()).length).toBeLessThanOrEqual(2);
  },
);

test("moves no covers when the reader scrolls while the list is on its way", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  await readAt(page, DEEP);
  const reply = Promise.withResolvers<undefined>();
  heldReply = reply.promise;
  const moved = await page.evaluateHandle((name) => {
    const seen = { moves: 0 };
    const frame = (): void => {
      seen.moves += document
        .getAnimations()
        .filter(({ id }) => id === name).length;
      requestAnimationFrame(frame);
    };
    frame();
    return seen;
  }, COVER_MOVE);

  await pickReadState(page, "Unread");
  await expect.poll(() => asked.places).toBe(1);
  await untilUnhurried(page);
  await page.getByRole("main").evaluate((main, count) => {
    const frame = (): void => {
      const listed = main
        .querySelector("li[aria-posinset]")
        ?.getAttribute("aria-setsize");
      if (listed !== String(count)) {
        main.scrollBy(0, 4);
        requestAnimationFrame(frame);
      }
    };
    frame();
  }, LIBRARY.length / 2);
  reply.resolve(undefined);
  await expectListed(page, LIBRARY.length / 2);
  await framesOrAMomentPassed(page);

  expect(await moved.evaluate((seen) => seen.moves)).toBe(0);
});

test("lands where the reader has scrolled to while the list was on its way, reading on to there once", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  await readAt(page, DEEP + 300);
  await readAt(page, DEEP);
  const reply = Promise.withResolvers<undefined>();
  heldReply = reply.promise;

  await pickReadState(page, "Unread");
  await expect.poll(() => asked.places).toBe(1);
  heldReply = undefined;
  await scrollToTop(page, DEEP + 200);
  const row = await rowOf(page, DEEP + 200);
  const [first = 0] = row.numbers;
  const next = { number: first + (first % 2), top: row.top };
  reply.resolve(undefined);

  await expectListed(page, LIBRARY.length / 2);
  await expectKept(page, next);
  expect(asked).toMatchObject({ places: 2, pages: 0 });
  expect(asked.throughs.length).toBeLessThanOrEqual(2);
});

test("asks for the place in the list last chosen, from wherever the reader scrolled to meanwhile", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  await readAt(page, DEEP);
  const reply = Promise.withResolvers<undefined>();
  heldReply = reply.promise;
  await pickReadState(page, "In progress");
  await expect.poll(() => asked.places).toBe(1);
  heldReply = undefined;
  await scrollToTop(page, DEEP - 300);
  const row = await rowOf(page, DEEP - 300);
  const [first = 0] = row.numbers;

  await pickReadState(page, "Unread");
  reply.resolve(undefined);

  await expectListed(page, LIBRARY.length / 2);
  await expectKept(page, { number: first + (first % 2), top: row.top });
});

test("keeps the place found for the filter last chosen when an answer for the one before comes late", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  const anchor = await readAt(page, DEEP);
  const next = { ...anchor, number: anchor.number + 3 };
  isUnread = (number) => number < 1000 || number >= next.number;
  const reply = Promise.withResolvers<undefined>();
  heldReply = reply.promise;
  await pickReadState(page, "In progress");
  await expect.poll(() => asked.places).toBe(1);
  heldReply = undefined;
  await pickReadState(page, "Unread");
  await expectListed(page, listedNow());
  await expectKeptInSight(page, next);
  asked = noneAsked();

  reply.resolve(undefined);
  await expectAllAnswered(page);
  expect(asked).toEqual(noneAsked());
  await emitFakeEvent(page, "library-changed");
  await expect.poll(() => asked.throughs.at(-1) ?? 0).toBeGreaterThan(1000);
  await expectAllAnswered(page);
  await framesOrAMomentPassed(page);

  await expectKeptInSight(page, next);
});

test("reads one page of a list nobody filtered, however deep the last change was", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the shortcut is a desktop's");
  await openLibrary(page);
  await openSortAndFilter(page);
  const anchor = await readAt(page, DEEP);
  await pickReadState(page, "Unread");
  await expectListed(page, LIBRARY.length / 2);
  await expect(tile(page, anchor.number + (anchor.number % 2))).toBeAttached();
  await page.getByRole("main").evaluate((main) => {
    main.scrollTo(0, 0);
  });
  await untilUnhurried(page);
  asked = noneAsked();

  await page.keyboard.press("Control+Shift+H");
  await expect(page.locator("main a[aria-label*='Sample']")).toHaveCount(0);
  await expect.poll(() => asked.pages).toBeGreaterThan(0);
  await framesOrAMomentPassed(page);

  expect(asked).toEqual({ places: 0, throughs: [], pages: 1 });
});

test("asks for no place, not even the last one, while no row in view is drawn yet", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  const anchor = await readAt(page, DEEP);
  isUnread = (number) => number !== anchor.number + 1;
  await pickReadState(page, "Unread");
  await expectListed(page, LIBRARY.length - 1);
  await expectKeptInSight(page, anchor);
  const reply = Promise.withResolvers<undefined>();
  heldReply = reply.promise;
  await page.getByRole("main").evaluate((main) => {
    main.scrollTo(0, main.scrollHeight);
  });
  await expect(page.locator("main li[aria-posinset]")).toHaveCount(0);
  await untilUnhurried(page);
  asked = noneAsked();

  await pickReadState(page, "Any");
  reply.resolve(undefined);
  await expectListed(page, LIBRARY.length);

  expect(asked.places).toBe(0);
  await expect(tile(page, anchor.number)).not.toBeInViewport();
});

test(
  "comes back to the place from a series opened while a deep list was read",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await pickReadState(page, "In progress");
    await expectListed(page, LIBRARY.length / EVERY_NEXT);
    const anchor = await readAt(page, DEEP, DEEP / EVERY_NEXT);
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;
    await pickReadState(page, "Any");
    await expect.poll(() => asked.places).toBe(1);

    await page.evaluate((id) => {
      const link = document.querySelector<HTMLElement>(
        `main [data-series-id="${id}"] [data-pickable-link]`,
      );
      link?.click();
    }, idOf(anchor.number));
    await expect(page).toHaveURL(/\/series\//);
    heldReply = undefined;
    reply.resolve(undefined);
    await page.goBack();

    await expectListed(page, LIBRARY.length);
    await expectKept(page, anchor);
  },
);

test(
  "keeps the series a filter put in the place as more are listed above it",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readAt(page, DEEP);
    const next = { ...anchor, number: anchor.number + 7 };
    const columns = (await rowOf(page, anchor.number)).numbers.length;
    const wholeRows = 100 * columns;
    isUnread = (number) => number <= wholeRows || number >= next.number;
    await pickReadState(page, "Unread");
    await expectListed(page, listedNow());
    await expectKeptInSight(page, next);
    await framesOrAMomentPassed(page);
    const rows = await recordRowAt(page, next.top);

    const newer = 4 * columns;
    isUnread = (number) => number <= wholeRows + newer || number >= next.number;
    await emitFakeEvent(page, "library-changed");
    await expectListed(page, listedNow());
    await expectAllAnswered(page);
    await framesOrAMomentPassed(page);

    expect(await rows()).toEqual([String(next.number)]);
  },
);

test(
  "keeps the series a filter put in the place while the next filter is read",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readAt(page, DEEP);
    const next = { ...anchor, number: anchor.number + 7 };
    isUnread = (number) => number < anchor.number || number >= next.number;
    await pickReadState(page, "Unread");
    await expectListed(page, listedNow());
    await expectKeptInSight(page, next);
    const rows = await recordRowAt(page, next.top);
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;

    await pickBookmarked(page, "Only");
    await expect.poll(() => asked.places).toBe(2);
    await untilUnhurried(page);

    expect(await rows()).toEqual([String(next.number)]);
    reply.resolve(undefined);
  },
);

test(
  "reads only the list last chosen when filters are chosen quickly",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readAt(page, DEEP);
    isBookmarked = (number) => number === anchor.number || number % 7 === 0;
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;

    await pickReadState(page, "Unread");
    await expect.poll(() => asked.places).toBe(1);
    await pickReadState(page, "In progress");
    await expect.poll(() => asked.places).toBe(2);
    await pickReadState(page, "Any");
    await pickBookmarked(page, "Only");
    await expect.poll(() => asked.places).toBeGreaterThanOrEqual(3);
    reply.resolve(undefined);

    await expectListed(page, listedNow());
    await expectKeptInSight(page, anchor);
    await framesOrAMomentPassed(page);
    expect(asked.pages).toBe(0);
    expect(asked.throughs).toHaveLength(1);
  },
);

test("keeps the row under the filters chosen where it is as the panel beside the page closes", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the panel docks on a desktop");
  await openLibrary(page);
  await openSortAndFilter(page);
  await pickReadState(page, "In progress");
  await expectListed(page, LIBRARY.length / EVERY_NEXT);
  const anchor = await readAt(page, DEEP, DEEP / EVERY_NEXT);
  const before = await bottomOfBars(page);

  await closeFilterPanel(page);

  expect(await bottomOfBars(page)).toBe(before);
  await expectKept(page, anchor);
});
