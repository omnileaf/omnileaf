import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryFilter,
  type LibraryListing,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  bottomOfBars,
  closeFilterPanel,
  DEEP,
  densityStep,
  expectKept,
  expectKeptInSight,
  expectListed,
  filterPanel,
  idOf,
  openLibrary,
  pickReadState,
  pressInPlace,
  readDeep,
  rowOf,
  scrollToTop,
  tile,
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
import { openViewOptions } from "./view-options.ts";

const LIBRARY = sampleSeries(3000);
const FEW_EVERY = 100;
const A_NUDGE_PX = 10;

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;
let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;
let pagesRead = 0;
let heldReply: Promise<void> | undefined;
let isUnread: (number: number) => boolean = isEven;

function isEven(number: number): boolean {
  return number % 2 === 0;
}

/** Unread keeps what the test says, In progress every hundredth and Read none at all. */
function letThrough(filter: LibraryFilter): readonly WireSeries[] {
  if (filter.finished === "only") {
    return [];
  }
  return LIBRARY.filter(({ localNumber }) => {
    switch (filter.started) {
      case "hide":
        return isUnread(localNumber);
      case "only":
        return localNumber % FEW_EVERY === 0;
      case "any":
        return true;
    }
  });
}

const BACKEND = {
  ...DEFAULT_BACKEND,
  librarySeries: async (after, listing) => {
    pagesRead += 1;
    await heldReply;
    return pagedSeries(() => letThrough(listing.filter))(after, listing);
  },
  librarySeriesCount: (filter) => letThrough(filter).length,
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

test.beforeEach(() => {
  storedListing = NEW_LIBRARY_LISTING;
  storedView = DEFAULT_LIBRARY_VIEW;
  pagesRead = 0;
  heldReply = undefined;
  isUnread = isEven;
});

function unreadCount(): number {
  return LIBRARY.filter(({ localNumber }) => isUnread(localNumber)).length;
}

test(
  "keeps the series at the top of a deep list in place as a filter goes on and off",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readDeep(page);
    isUnread = (number) => number === anchor.number || isEven(number);

    await pickReadState(page, "Unread");
    await expectListed(page, unreadCount());
    await expectKeptInSight(page, anchor);

    await pickReadState(page, "Any");
    await expectListed(page, LIBRARY.length);
    await expectKeptInSight(page, anchor);
  },
);

test(
  "puts the nearest series left in the place of one a filter takes out",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readDeep(page);
    const next = { ...anchor, number: anchor.number + 2 };
    isUnread = (number) =>
      number === next.number || Math.abs(number - anchor.number) > 10;

    await pickReadState(page, "Unread");
    await expectListed(page, unreadCount());
    await expectKeptInSight(page, next);

    await pickReadState(page, "Any");
    await expectListed(page, LIBRARY.length);
    await expectKeptInSight(page, anchor);
  },
);

for (const { state, shown } of [
  { state: "Read", shown: "nothing" },
  { state: "In progress", shown: "a few" },
] as const) {
  test(
    `comes back to where the reader was once a filter showing ${shown} goes`,
    { tag: "@native" },
    async ({ page }) => {
      await openLibrary(page);
      await openSortAndFilter(page);
      const anchor = await readDeep(page);

      await pickReadState(page, state);
      if (shown === "nothing") {
        await expect(
          page.locator("main [data-slot='empty-title']"),
        ).toBeAttached();
      } else {
        await expectListed(page, LIBRARY.length / FEW_EVERY);
      }
      await pickReadState(page, "Any");

      await expectListed(page, LIBRARY.length);
      await expectKept(page, anchor);
    },
  );
}

test("comes back to where the reader was from the empty list's own button", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  const anchor = await readDeep(page);
  await pickReadState(page, "Read");
  await expect(page.locator("main [data-slot='empty-title']")).toBeAttached();
  await page.keyboard.press("Escape");

  await pressInPlace(page.getByRole("button", { name: "Clear all filters" }));

  await expectListed(page, LIBRARY.length);
  await expectKept(page, anchor);
});

test(
  "ends a filter put on and straight off again where the reader was",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readDeep(page);
    const held = Promise.withResolvers<undefined>();
    heldReply = held.promise;

    await pickReadState(page, "Unread");
    await pickReadState(page, "Read");
    await pickReadState(page, "Any");
    held.resolve(undefined);

    await expectListed(page, LIBRARY.length);
    await expectKept(page, anchor);
  },
);

test("keeps a place the reader scrolled to with the filter on", async ({
  page,
}) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  await readDeep(page);
  await pickReadState(page, "Unread");
  await expectListed(page, unreadCount());
  const scrolledTo = 2 * DEEP - 400;
  await scrollToTop(page, scrolledTo, scrolledTo / 2);
  const [number = scrolledTo] = (await rowOf(page, scrolledTo)).numbers;
  const moved = { number, top: (await rowOf(page, number)).top };

  await pickReadState(page, "Any");

  await expectListed(page, LIBRARY.length);
  await expectKept(page, moved);
});

test("keeps the series at the top of a deep list in place as the filter panel docks beside it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the panel docks on a desktop");
  await openLibrary(page);
  const anchor = await readDeep(page);
  const button = page
    .getByRole("main")
    .getByRole("button", { name: /^Sort and filter/ });

  await pressInPlace(button);
  await expect(
    page.getByRole("complementary", { name: "Sort and filter" }),
  ).toBeVisible();
  await expectKept(page, anchor);

  await pressInPlace(button);
  await expect(
    page.getByRole("complementary", { name: "Sort and filter" }),
  ).toHaveCount(0);
  await expectKept(page, anchor);
});

test("starts at the top again once the order changes", async ({ page }) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  await readDeep(page);

  await pressInPlace(
    filterPanel(page)
      .getByRole("button", { name: /^Order: / })
      .first(),
  );

  await expect
    .poll(() => page.getByRole("main").evaluate((main) => main.scrollTop))
    .toBe(0);
});

test("stays at the top as a filter goes on and off there", async ({ page }) => {
  await openLibrary(page);
  await openSortAndFilter(page);

  await pickReadState(page, "Unread");
  await expectListed(page, unreadCount());
  await pickReadState(page, "Any");
  await expectListed(page, LIBRARY.length);

  await expect(tile(page, 1)).toBeInViewport();
  expect(await page.getByRole("main").evaluate((main) => main.scrollTop)).toBe(
    0,
  );
});

test(
  "leaves the page still when the list is seen from its start",
  { tag: "@native" },
  async ({ page }) => {
    const main = page.getByRole("main");
    isUnread = (number) => number >= DEEP;
    await openLibrary(page);
    await openSortAndFilter(page);
    await pickReadState(page, "Unread");
    await expectListed(page, unreadCount());
    await main.evaluate((screen, top) => {
      screen.scrollTo(0, top);
    }, A_NUDGE_PX);
    await framesOrAMomentPassed(page);

    await pickReadState(page, "Any");
    await expectListed(page, LIBRARY.length);

    await expect(tile(page, 1)).toBeInViewport();
    expect(
      await main.evaluate((screen) => screen.scrollTop),
    ).toBeLessThanOrEqual(A_NUDGE_PX);
  },
);

test("reads one page of a filter chosen at the top", async ({ page }) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  await framesOrAMomentPassed(page);
  pagesRead = 0;

  await pickReadState(page, "Unread");
  await expectListed(page, unreadCount());

  expect(pagesRead).toBe(1);
});

test.describe("with a set number of covers a row", () => {
  test.beforeEach(() => {
    storedView = { ...DEFAULT_LIBRARY_VIEW, fitsCoversToWidth: false };
  });

  test(
    "keeps the series at the top of a deep list in place as the covers change size",
    { tag: "@native" },
    async ({ page }) => {
      await openLibrary(page);
      const options = await openViewOptions(page);
      const anchor = await readDeep(page);
      const before = (await rowOf(page, anchor.number)).numbers.length;

      await pressInPlace(densityStep(options, "Fewer"));
      await expect
        .poll(async () => (await rowOf(page, anchor.number)).numbers.length)
        .toBe(before - 1);
      await expectKept(page, anchor);

      await pressInPlace(densityStep(options, "More"));
      await pressInPlace(densityStep(options, "More"));
      await expect
        .poll(async () => (await rowOf(page, anchor.number)).numbers.length)
        .toBe(before + 1);
      await expectKept(page, anchor);
    },
  );

  test("ends two quick steps where the reader was", async ({ page }) => {
    await openLibrary(page);
    const options = await openViewOptions(page);
    const anchor = await readDeep(page);
    const before = (await rowOf(page, anchor.number)).numbers.length;

    await densityStep(options, "Fewer").evaluate((step) => {
      if (step instanceof HTMLElement) {
        step.click();
        step.click();
      }
    });

    await expect
      .poll(async () => (await rowOf(page, anchor.number)).numbers.length)
      .toBeLessThan(before);
    await expectKept(page, anchor);
  });
});

for (const view of ["Compact", "List"]) {
  test(
    `keeps the series at the top of a deep list in place as the view turns to ${view}`,
    { tag: "@native" },
    async ({ page }) => {
      await openLibrary(page);
      const options = await openViewOptions(page);
      const anchor = await readDeep(page);

      await pressInPlace(
        options.getByRole("radio", { name: view, exact: true }),
      );

      await expect.poll(() => storedView.display).toBe(view.toLowerCase());
      await expectKept(page, anchor);

      await pressInPlace(
        options.getByRole("radio", { name: "Grid", exact: true }),
      );
      await expect.poll(() => storedView.display).toBe("grid");
      await expectKept(page, anchor);
    },
  );
}

function focusedSeries(page: Page): Promise<string | undefined> {
  return page.evaluate(
    () =>
      document.activeElement?.closest<HTMLElement>("[data-series-id]")?.dataset
        .seriesId,
  );
}

test("keeps the focused series in place, and focused, as a filter goes on and off", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the filter beside the covers is a desktop's");
  await openLibrary(page);
  await openSortAndFilter(page);
  const { number: top } = await readDeep(page);
  const second = top + (await rowOf(page, top)).numbers.length;
  const row = await rowOf(page, second);
  const focused = { number: row.numbers.at(-1) ?? second, top: row.top };
  isUnread = (number) => number === focused.number || isEven(number);
  await tile(page, focused.number)
    .locator("[data-pickable-link]")
    .evaluate((link) => {
      if (link instanceof HTMLElement) {
        link.focus({ preventScroll: true });
      }
    });

  await pickReadState(page, "Unread");
  await expectListed(page, unreadCount());
  await expectKept(page, focused);
  expect(await focusedSeries(page)).toBe(idOf(focused.number));

  await pickReadState(page, "Any");
  await expectListed(page, LIBRARY.length);
  await expectKept(page, focused);
  expect(await focusedSeries(page)).toBe(idOf(focused.number));
});

test("keeps the series picked, and the place, as a filter goes on and off", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the filter beside the covers is a desktop's");
  await openLibrary(page);
  await openSortAndFilter(page);
  const anchor = await readDeep(page);
  isUnread = (number) => number === anchor.number || isEven(number);
  const picked = [anchor.number, anchor.number + 1];
  for (const number of picked) {
    await tile(page, number)
      .locator("[data-pickable-link]")
      .dispatchEvent("click", { ctrlKey: true, metaKey: true });
  }
  const checks = page.getByRole("main").getByRole("checkbox", {
    name: /Sample Series/,
    checked: true,
  });
  await expect(checks).toHaveCount(picked.length);
  const kept = { ...anchor, top: (await rowOf(page, anchor.number)).top };

  await pickReadState(page, "Unread");
  await expectListed(page, unreadCount());
  await expectKeptInSight(page, kept);
  await expect(tile(page, anchor.number).getByRole("checkbox")).toBeChecked();

  await pickReadState(page, "Any");
  await expectListed(page, LIBRARY.length);
  await expectKeptInSight(page, kept);
  await expect(checks).toHaveCount(picked.length);
});

test(
  "comes back from a series to the same place in a filtered list",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const anchor = await readDeep(page);
    isUnread = (number) => number === anchor.number || isEven(number);
    await pickReadState(page, "Unread");
    await expectListed(page, unreadCount());
    await closeFilterPanel(page);
    const kept = {
      ...anchor,
      top: Math.max(anchor.top, await bottomOfBars(page)),
    };
    await expectKept(page, kept);

    await tile(page, anchor.number)
      .locator("[data-pickable-link]")
      .dispatchEvent("click");
    await expect(page).toHaveURL(/\/series\//);
    await page.goBack();

    await expectListed(page, unreadCount());
    await expectKept(page, kept);
  },
);

test.describe("grouped by writer", () => {
  const NEWER_FROM = 1000;
  const READ_WRITER_FROM = 61;
  const NEXT_WRITER_FROM = 2000;
  const PER_WRITER = 200;
  let newer = 0;

  function writtenBy(name: string, filter: LibraryFilter): WireSeries[] {
    return letThrough(filter).filter(({ localNumber: number }) => {
      switch (name) {
        case "Author A":
          return number < READ_WRITER_FROM;
        case "Author B":
          return (
            number >= READ_WRITER_FROM && number < READ_WRITER_FROM + PER_WRITER
          );
        default:
          return (
            (number >= NEWER_FROM && number < NEWER_FROM + newer) ||
            (number >= NEXT_WRITER_FROM &&
              number < NEXT_WRITER_FROM + PER_WRITER)
          );
      }
    });
  }

  test.use({
    backend: {
      ...BACKEND,
      libraryWriters: () => ({
        writers: ["Author A", "Author B", "Author C"].map((name) => ({
          name,
          seriesCount: writtenBy(name, NEW_LIBRARY_LISTING.filter).length,
        })),
        next: null,
      }),
      writerSeries: (name, after, listing) =>
        pagedSeries(() => writtenBy(name, listing.filter))(after, listing),
      writerSeriesCount: (name, filter) => writtenBy(name, filter).length,
      writerlessSeries: () => ({ series: [], next: null }),
      writerlessSeriesCount: () => 0,
    },
  });

  test.beforeEach(() => {
    newer = 0;
    storedView = {
      ...DEFAULT_LIBRARY_VIEW,
      fitsCoversToWidth: false,
      groupBy: "creator",
    };
  });

  async function scrollOnTo(page: Page, number: number): Promise<void> {
    const to = (await bottomOfBars(page)) + A_NUDGE_PX;
    await expect
      .poll(
        async () => {
          const { top } = await rowOf(page, number);
          await page.getByRole("main").evaluate(
            (main, by) => {
              main.scrollBy(0, by ?? main.clientHeight / 2);
            },
            Number.isNaN(top) ? null : top - to,
          );
          return Math.abs(top - to);
        },
        { intervals: [50], timeout: 20_000 },
      )
      .toBeLessThan(2);
  }

  test(
    "keeps the next writer's first series in the place as more are listed above it",
    { tag: "@native" },
    async ({ page }) => {
      await openLibrary(page);
      await openSortAndFilter(page);
      const looked = READ_WRITER_FROM + PER_WRITER / 2;
      await scrollOnTo(page, looked);
      const row = await rowOf(page, looked);
      isUnread = (number) => number < READ_WRITER_FROM || number >= NEWER_FROM;
      await pickReadState(page, "Unread");
      const next = { number: NEXT_WRITER_FROM, top: row.top };
      await expectKeptInSight(page, next);

      newer = 4 * row.numbers.length;
      await emitFakeEvent(page, "library-changed");
      await expect(tile(page, NEWER_FROM + newer - 1)).toBeAttached();

      await framesOrAMomentPassed(page);
      await expectKeptInSight(page, next);
    },
  );
});
