import type { Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryFilter,
  type LibraryListing,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { COVER_MOVE } from "../../src/lib/library/cover-moves.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  type Anchor,
  densityStep,
  expectKept,
  expectListed,
  filterPanel,
  idOf,
  openLibrary,
  pickReadState,
  pressInPlace,
  readDeep,
  rowOf,
  tile,
  untilUnhurried,
} from "./deep-library.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesOrAMomentPassed,
  test,
  viewportOf,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { openSortAndFilter } from "./library-controls.ts";
import {
  pagedSeries,
  sampleSeries,
  type WireSeries,
} from "./series-catalog.ts";
import { openViewOptions } from "./view-options.ts";

const REAL_TITLE = "Hidden Story";
const COVER_IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#7fcb9d"/></svg>`;
const COVER_OF = /thumb\/v1\/[^/]+\/(\d+)\//;
const FARTHEST_COVER_DRAWN = 100;
const JUST_IN_VIEW_PX = 20;
const CLEAR_OF_THE_BARS_PX = 120;
const ROOM_FOR_FILTERS_PX = 60;
const LIBRARY = sampleSeries(3000).map((series) => ({
  ...series,
  title: `${REAL_TITLE} ${String(series.localNumber)}`,
  cover: `thumb/v1/0190a3e4-0000-8000-8000-000000000001/${String(series.localNumber)}/1`,
}));

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;
let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;
let heldReply: Promise<void> | undefined;
let isUnread: (number: number) => boolean;
let coversAsked: number[] = [];
let withNewCovers: ReadonlySet<number> = new Set();

function letThrough(filter: LibraryFilter): readonly WireSeries[] {
  return filter.started === "hide"
    ? LIBRARY.filter(({ localNumber }) => isUnread(localNumber))
    : LIBRARY;
}

function withItsNewCover(series: WireSeries): WireSeries {
  return withNewCovers.has(series.localNumber)
    ? { ...series, cover: series.cover?.replace(/1$/u, "2") ?? null }
    : series;
}

const BACKEND = {
  ...DEFAULT_BACKEND,
  librarySeries: async (after, listing) => {
    await heldReply;
    const found = await pagedSeries(() => letThrough(listing.filter))(
      after,
      listing,
    );
    return { ...found, series: found.series.map(withItsNewCover) };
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

test.beforeEach(async ({ page }) => {
  storedListing = NEW_LIBRARY_LISTING;
  storedView = { ...DEFAULT_LIBRARY_VIEW, fitsCoversToWidth: false };
  heldReply = undefined;
  isUnread = (number) => number !== 1;
  coversAsked = [];
  withNewCovers = new Set();
  await page.route(fakeProtocolRoute("omni"), (route) => {
    const number = COVER_OF.exec(
      decodeURIComponent(route.request().url()),
    )?.[1];
    if (number !== undefined) {
      coversAsked.push(Number(number));
    }
    return route.fulfill({ contentType: "image/svg+xml", body: COVER_IMAGE });
  });
});

/** The numbers of the series whose covers are on their way to a new place. */
function movingSeries(page: Page): Promise<number[]> {
  return page.evaluate(
    (name) =>
      document
        .getAnimations()
        .filter(({ id }) => id === name)
        .flatMap(({ effect }) =>
          effect instanceof KeyframeEffect &&
          effect.target instanceof HTMLElement
            ? [Number(effect.target.dataset.seriesId?.slice(-12))]
            : [],
        ),
    COVER_MOVE,
  );
}

async function inView(page: Page): Promise<number[]> {
  return page.getByRole("main").evaluate((main) => {
    const view = main.getBoundingClientRect();
    return [
      ...main.querySelectorAll<HTMLElement>("li [data-series-id]"),
    ].flatMap((cell) => {
      const { top, bottom } = cell.getBoundingClientRect();
      return bottom > view.top && top < view.bottom
        ? [Number(cell.dataset.seriesId?.slice(-12))]
        : [];
    });
  });
}

async function boxLeftAndTop(page: Page, number: number) {
  return tile(page, number).evaluate((cell) => {
    const { left, top, width } = cell.getBoundingClientRect();
    return [left, top, width].map(Math.round);
  });
}

async function finishMoves(page: Page): Promise<void> {
  await page.evaluate((name) => {
    for (const move of document.getAnimations()) {
      if (move.id === name) {
        move.finish();
      }
    }
  }, COVER_MOVE);
}

test(
  "moves the covers a filter leaves from where they were, and none that go or arrive",
  { tag: "@native" },
  async ({ page }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await openSortAndFilter(page);
    await untilUnhurried(page);
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;
    await pickReadState(page, "Unread");
    await framesOrAMomentPassed(page);
    const wasInView = await inView(page);
    const from = await boxLeftAndTop(page, 2);

    reply.resolve(undefined);
    await expectListed(page, LIBRARY.length - 1);
    await expect.poll(() => movingSeries(page)).toContain(2);

    const moving = await movingSeries(page);
    expect(moving).not.toContain(1);
    expect(wasInView).toEqual(expect.arrayContaining(moving));
    expect(await boxLeftAndTop(page, 2)).toEqual(from);
    await finishMoves(page);
    expect(await movingSeries(page)).toEqual([]);
    expect((await rowOf(page, 2)).numbers[0]).toBe(2);
  },
);

test(
  "grows the covers from the size they were around the row being read",
  { tag: "@native" },
  async ({ page }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const options = await openViewOptions(page);
    const anchor = await readDeep(page);
    const from = await boxLeftAndTop(page, anchor.number);
    await untilUnhurried(page);

    await pressInPlace(densityStep(options, "Fewer"));

    await expect.poll(() => movingSeries(page)).toContain(anchor.number);
    expect(await boxLeftAndTop(page, anchor.number)).toEqual(from);
    await finishMoves(page);
    const [, , width = 0] = await boxLeftAndTop(page, anchor.number);
    expect(width).toBeGreaterThan(from[2] ?? Number.POSITIVE_INFINITY);
    await expectKept(page, anchor);
  },
);

interface TileFrame {
  readonly top: number;
  readonly isMoving: boolean;
}

interface TileRecord {
  readonly frames: TileFrame[];
  fades: number;
}

/** Notes, on every frame, where a tile's row stands and whether its cover is on its way, and counts the fades its pictures start. */
async function recordTile(
  page: Page,
  number: number,
): Promise<() => Promise<TileRecord>> {
  const record = await page.evaluateHandle(
    ({ id, name }) => {
      const seen: TileRecord = { frames: [], fades: 0 };
      const selector = `main [data-series-id="${id}"]`;
      document.addEventListener("transitionrun", ({ target, propertyName }) => {
        if (
          propertyName === "opacity" &&
          target instanceof HTMLImageElement &&
          target.closest(selector) !== null
        ) {
          seen.fades += 1;
        }
      });
      const frame = (): void => {
        const cell = document.querySelector(selector);
        seen.frames.push({
          top: cell?.parentElement?.getBoundingClientRect().top ?? Number.NaN,
          isMoving:
            cell?.getAnimations().some((motion) => motion.id === name) ?? false,
        });
        requestAnimationFrame(frame);
      };
      frame();
      return seen;
    },
    { id: idOf(number), name: COVER_MOVE },
  );
  return () => record.evaluate((seen) => seen);
}

/** Reads from deep in the list with room over the row for the filters chosen, whose own row then leaves it where it is. */
async function readDeepBelowFilters(page: Page): Promise<Anchor> {
  const { number } = await readDeep(page);
  await page.getByRole("main").evaluate((main, room) => {
    main.scrollBy(0, -room);
  }, ROOM_FOR_FILTERS_PX);
  await framesOrAMomentPassed(page);
  return { number, top: (await rowOf(page, number)).top };
}

test(
  "crossfades a cover that changes with the filter once, its row held still or moving",
  { tag: "@native" },
  async ({ page }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await openSortAndFilter(page);
    const { number: held } = await readDeepBelowFilters(page);
    const [gone, moved] = [held + 1, held + 2];
    for (const number of [held, moved]) {
      await expect(tile(page, number).locator("img")).toHaveJSProperty(
        "complete",
        true,
      );
    }
    isUnread = (number) => number !== gone;
    withNewCovers = new Set([held, moved]);
    await untilUnhurried(page);
    const heldRecord = await recordTile(page, held);
    const movedRecord = await recordTile(page, moved);

    await pickReadState(page, "Unread");
    await expectListed(page, LIBRARY.length - 1);
    await expect.poll(() => movingSeries(page)).toContain(moved);
    for (const number of [held, moved]) {
      const pictures = tile(page, number).locator("img");
      await expect(pictures.last()).toHaveAttribute("src", /2$/u);
      await expect(pictures).toHaveCount(1);
    }
    await finishMoves(page);
    await expect.poll(() => movingSeries(page)).toEqual([]);

    const still = await heldRecord();
    const tops = still.frames.map(({ top }) => top);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
    expect(still.frames.some(({ isMoving }) => isMoving)).toBe(false);
    expect(still.fades).toBe(1);
    const onItsWay = await movedRecord();
    expect(onItsWay.frames.some(({ isMoving }) => isMoving)).toBe(true);
    expect(onItsWay.fades).toBe(1);
  },
);

for (const still of ["reduced motion", "Navigation off"] as const) {
  test(
    `puts the covers where they go at once with ${still}`,
    { tag: "@native" },
    async ({ page }) => {
      if (still === "reduced motion") {
        await page.emulateMedia({ reducedMotion: "reduce" });
      } else {
        await page.addInitScript((key) => {
          localStorage.setItem(key, "navigation");
        }, ANIMATIONS_PREFERENCE_KEY);
      }
      await holdScriptedAnimations(page);
      await openLibrary(page);
      await openSortAndFilter(page);
      const anchor = await readDeepBelowFilters(page);
      isUnread = (number) => number !== anchor.number + 1;
      await untilUnhurried(page);

      await pickReadState(page, "Unread");
      await expectListed(page, LIBRARY.length - 1);

      await expectKept(page, anchor);
      expect(await movingSeries(page)).toEqual([]);
    },
  );
}

test("settles at once when another filter comes while the covers move", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await openLibrary(page);
  await openSortAndFilter(page);
  await untilUnhurried(page);
  await pickReadState(page, "Unread");
  await expect.poll(() => movingSeries(page)).toContain(2);

  await pickReadState(page, "Any");

  await expectListed(page, LIBRARY.length);
  await expect(tile(page, 1)).toBeInViewport();
  await expect.poll(() => movingSeries(page)).toEqual([]);
});

test("settles at once while the list is scrolling", async ({ page }) => {
  await holdScriptedAnimations(page);
  await openLibrary(page);
  await openSortAndFilter(page);
  await readDeep(page);
  await untilUnhurried(page);
  const unread = filterPanel(page).getByRole("radio", {
    name: "Unread",
    exact: true,
  });

  await unread.evaluate(async (choice) => {
    const main = document.querySelector("main");
    main?.scrollBy(0, 1);
    await new Promise((resolve) => {
      main?.addEventListener("scroll", resolve, { once: true });
    });
    if (choice instanceof HTMLElement) {
      choice.click();
    }
  });

  await expectListed(page, LIBRARY.length - 1);
  await framesOrAMomentPassed(page);
  expect(await movingSeries(page)).toEqual([]);
});

test("settles at once when the covers left would cross most of the view", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await openLibrary(page);
  await openSortAndFilter(page);
  const last = Math.max(...(await inView(page)));
  const { width, height } = viewportOf(page);
  const spare = await tile(page, last).evaluate(
    (cell) =>
      (cell.closest("main")?.getBoundingClientRect().bottom ?? 0) -
      cell.getBoundingClientRect().top,
  );
  await page.setViewportSize({
    width,
    height: Math.floor(height - spare + JUST_IN_VIEW_PX),
  });
  isUnread = (number) => number >= last;
  await untilUnhurried(page);

  await pickReadState(page, "Unread");
  await expect
    .poll(async () => (await rowOf(page, last)).numbers[0])
    .toBe(last);

  expect(await movingSeries(page)).toEqual([]);
});

test("asks for no cover far from the one being read", async ({ page }) => {
  await openLibrary(page);
  await openSortAndFilter(page);
  const anchor = await readDeepBelowFilters(page);
  coversAsked = [];
  isUnread = (number) => number % 2 === 0 || number === anchor.number;

  await pickReadState(page, "Unread");
  await expectListed(page, letThrough(storedListing.filter).length);
  await expectKept(page, anchor);
  await framesOrAMomentPassed(page);

  expect(coversAsked.length).toBeGreaterThan(0);
  expect(
    coversAsked.filter(
      (number) => Math.abs(number - anchor.number) > FARTHEST_COVER_DRAWN,
    ),
  ).toEqual([]);
});

test(
  "says what is chosen and how many match before the covers change",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;

    await pickReadState(page, "Unread");

    await expect(filterPanel(page)).toContainText(
      (LIBRARY.length - 1).toLocaleString("en"),
    );
    await expect(tile(page, 1)).toBeAttached();
    reply.resolve(undefined);
    await expect(tile(page, 1)).toHaveCount(0);
  },
);

test.describe("in Screenshot mode", () => {
  test("shows no real title or cover on any frame of a filter", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });
    await page.goto("/");
    await expect(tile(page, 1)).toBeVisible();
    await openSortAndFilter(page);

    await pickReadState(page, "Unread");
    await expectListed(page, LIBRARY.length - 1);

    expect(await movingSeries(page)).toEqual([]);
    await expect(page.getByText(REAL_TITLE)).toHaveCount(0);
    expect(coversAsked).toEqual([]);
  });

  test("masks covers that are moving as it comes on", async ({ page }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await openSortAndFilter(page);
    await untilUnhurried(page);
    await pickReadState(page, "Unread");
    await expect.poll(() => movingSeries(page)).toContain(2);
    await page.evaluate((name) => {
      const frame = (): void => {
        const isMasked = !(
          document.querySelector("main")?.textContent ?? ""
        ).includes("Hidden Story");
        const isMoving = document.getAnimations().some(({ id }) => id === name);
        document.documentElement.dataset.movedMasked = String(
          document.documentElement.dataset.movedMasked === "true" ||
            (isMasked && isMoving),
        );
        requestAnimationFrame(frame);
      };
      frame();
    }, COVER_MOVE);

    await page.keyboard.press("Control+Shift+H");

    await expect(page.getByRole("main").getByText(REAL_TITLE)).toHaveCount(0);
    await expect(tile(page, 2).locator("img")).toHaveCount(0);
    expect(await movingSeries(page)).toEqual([]);
    await expect(page.locator("html")).toHaveAttribute(
      "data-moved-masked",
      "false",
    );
  });
});

test.describe("with a series under two writers", () => {
  const SHARED = 60;
  const LONGEST = 180;
  const WRITERS = ["Author A", "Author B", "Author C"] as const;
  const LONG_WRITERS: Partial<Record<string, readonly WireSeries[]>> = {
    "Author A": LIBRARY.slice(0, LONGEST),
    "Author B": LIBRARY.slice(SHARED - 1, 200),
    "Author C": LIBRARY.slice(400, 460),
  };
  let byWriter = LONG_WRITERS;

  function writtenBy(name: string, filter: LibraryFilter) {
    return (byWriter[name] ?? []).filter(
      ({ localNumber }) => filter.started !== "hide" || isUnread(localNumber),
    );
  }

  test.use({
    backend: {
      ...BACKEND,
      libraryWriters: () => ({
        writers: WRITERS.map((name) => ({
          name,
          seriesCount: byWriter[name]?.length ?? 0,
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
    byWriter = LONG_WRITERS;
    storedView = {
      ...DEFAULT_LIBRARY_VIEW,
      fitsCoversToWidth: false,
      groupBy: "creator",
    };
  });

  function group(page: Page, name: string) {
    return page.locator(`[data-library-cover-group="writer:${name}"]`);
  }

  function topIn(page: Page, name: string, number: number): Promise<number> {
    return page
      .getByRole("main")
      .evaluate(
        (main, [key, id]) =>
          main
            .querySelector(
              `[data-library-cover-group="writer:${key}"] [data-series-id="${id}"]`,
            )
            ?.getBoundingClientRect().top ?? Number.NaN,
        [name, idOf(number)] as const,
      );
  }

  test("moves a series from its own place under each writer", async ({
    page,
  }) => {
    const [first, second, shared] = [1, 2, 3];
    byWriter = {
      "Author A": LIBRARY.slice(0, shared),
      "Author B": LIBRARY.slice(shared - 1, shared + 2),
    };
    isUnread = (number) => number !== first;
    await holdScriptedAnimations(page);
    await page.goto("/");
    await expect(tile(page, shared)).toHaveCount(2);
    await openSortAndFilter(page);
    await untilUnhurried(page);

    await pickReadState(page, "Unread");
    await expect(tile(page, first)).toHaveCount(0);
    await expect.poll(() => movingSeries(page)).toContain(second);

    expect((await movingSeries(page)).toSorted()).toEqual([second, shared]);
    expect(await topIn(page, "Author A", shared)).toBeLessThan(
      await topIn(page, "Author B", shared),
    );
  });

  test("keeps the place in the writer being read, not the other one", async ({
    page,
  }) => {
    await page.goto("/");
    await openSortAndFilter(page);
    const second = group(page, "Author B");
    const lastOfFirst = group(page, "Author A").locator(
      `[data-series-id="${idOf(LONGEST)}"]`,
    );
    await expect
      .poll(async () => {
        await page.getByRole("main").evaluate((main, below) => {
          const found = main.querySelector(
            '[data-library-cover-group="writer:Author B"]',
          );
          main.scrollBy(
            0,
            found === null
              ? main.clientHeight
              : found.getBoundingClientRect().top -
                  main.getBoundingClientRect().top -
                  below,
          );
        }, CLEAR_OF_THE_BARS_PX);
        return (await lastOfFirst.count()) === 1
          ? topIn(page, "Author B", SHARED)
          : Number.NaN;
      })
      .toBeLessThan(400);
    await expect(second).toBeInViewport();
    await framesOrAMomentPassed(page);
    const before = await topIn(page, "Author B", SHARED);
    isUnread = (number) => number === SHARED || number % 2 === 0;

    await pickReadState(page, "Unread");

    await expect(group(page, "Author B").locator("li").first()).toHaveAttribute(
      "aria-posinset",
      /\d+/,
    );
    await expect
      .poll(async () =>
        Math.abs((await topIn(page, "Author B", SHARED)) - before),
      )
      .toBeLessThanOrEqual(2);
    await expect(
      group(page, "Author A").locator(
        `[data-series-id="${idOf(LONGEST - 1)}"]`,
      ),
    ).toHaveCount(0);
  });
});
