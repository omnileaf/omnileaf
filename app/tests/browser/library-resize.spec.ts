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
  expectKept,
  expectListed,
  filterPanel,
  openLibrary,
  pickReadState,
  rowOf,
  scrollToTop,
  tile,
  untilUnhurried,
} from "./deep-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesOrAMomentPassed,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";
import { entry } from "./history-entries.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(600);
const DEEP = 301;
const NARROWEST_WINDOW = 700;
const DRAG_STEP_PX = 45;
const PART_OF_A_COVER_PX = 50;
const ROOM_ABOVE_PX = 8;
const A_ROW_OR_MORE_PX = 400;
const FAR_PX = 6000;
const ROWS_INTO_A_GROUP = 20;

const EACH_WRITER_HAS = 50;
const ROUND_TRIPS = 2;
const BESIDE = sampleSeries(40, 2001);
const CATEGORIES = [
  { id: "7d1c0000-0000-4000-8000-000000000001", name: "Manga" },
  { id: "7d1c0000-0000-4000-8000-000000000002", name: "Comics" },
];
const WRITERS = Array.from(
  { length: LIBRARY.length / EACH_WRITER_HAS },
  (_, index) => ({
    name: `Author ${String(index + 1).padStart(3, "0")}`,
    seriesCount: EACH_WRITER_HAS,
  }),
);
const UNFINISHED = Array.from({ length: 5 }, (_, index) =>
  entry(index + 1, "2026-10-08T20:00:00Z", {
    state: "page",
    page: 10,
    pageCount: 40,
  }),
);

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;
let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;
let hasTabs = false;
let heldReply: Promise<void> | undefined;

function writtenBy(writer: string) {
  const number = Number(writer.slice(-3));
  return LIBRARY.slice(
    (number - 1) * EACH_WRITER_HAS,
    number * EACH_WRITER_HAS,
  );
}

/** Unread lets through every other series and Read none at all. */
function listed(filter: LibraryFilter) {
  if (filter.finished === "only") {
    return [];
  }
  return filter.started === "any"
    ? LIBRARY
    : LIBRARY.filter(({ localNumber }) => localNumber % 2 === 1);
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: async (after, listing) => {
      await heldReply;
      return pagedSeries(() => listed(listing.filter))(after, listing);
    },
    librarySeriesPlace: async (_section, series, listing) => {
      await heldReply;
      return listed(listing.filter).filter(({ id }) => id < series).length;
    },
    librarySeriesThrough: async (_section, rows, listing) => {
      await heldReply;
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
    libraryView: () => storedView,
    setLibraryView: (view) => {
      storedView = view;
      return null;
    },
    libraryCategories: () => (hasTabs ? [...CATEGORIES] : []),
    categorySeries: (_category, after, listing) =>
      pagedSeries(() => BESIDE)(after, listing),
    categorySeriesCount: () => BESIDE.length,
    libraryWriters: () => ({ writers: WRITERS, next: null }),
    writerSeries: (writer, after, listing) =>
      pagedSeries(() => writtenBy(writer))(after, listing),
    writerSeriesCount: () => EACH_WRITER_HAS,
    writerlessSeries: () => ({ series: [], next: null }),
    writerlessSeriesCount: () => 0,
    readingHistory: (_after, of) => ({
      entries: of.kind === "unfinished" ? [...UNFINISHED] : [],
      next: null,
    }),
  } satisfies FakeBackend,
  platform: async (
    { platform, browserName, hasTouch, viewport },
    use,
  ): Promise<void> => {
    const isTablet =
      hasTouch && viewport !== null && viewport.width >= MEDIUM_MIN_WIDTH;
    await use(
      platform ??
        (isTablet && browserName === "chromium" ? "android" : undefined),
    );
  },
});

test.beforeEach(() => {
  storedListing = NEW_LIBRARY_LISTING;
  storedView = DEFAULT_LIBRARY_VIEW;
  hasTabs = false;
  heldReply = undefined;
});

interface Size {
  readonly width: number;
  readonly height: number;
}

/** A frame as it was painted: the series of the first row the bars leave whole, and where the one followed stood. */
interface PaintedFrame {
  readonly width: number;
  readonly scrolledTo: number;
  readonly firstRow: readonly number[];
  readonly isFollowedInView: boolean;
}

interface Painted {
  readonly followed: number;
  readonly frames: () => Promise<readonly PaintedFrame[]>;
}

/** Notes what each frame painted, from a task queued by the frame, which runs once it is drawn, unless the window took another size before that task and no frame has drawn it yet. */
async function recordPainted(page: Page, followed?: number): Promise<Painted> {
  const record = await page.evaluateHandle((wanted) => {
    const frames: PaintedFrame[] = [];
    const numberOf = (row: Element): number =>
      Number(
        row
          .querySelector<HTMLElement>("[data-series-id]")
          ?.dataset.seriesId?.slice(-12),
      );
    const look = (follows: number | undefined): PaintedFrame => {
      const main = document.querySelector("main");
      if (main === null) {
        return {
          width: innerWidth,
          scrolledTo: 0,
          firstRow: [],
          isFollowedInView: false,
        };
      }
      const view = main.getBoundingClientRect();
      const bars = Math.max(
        view.top,
        ...[
          ...main.querySelectorAll(
            ":scope > *, [data-page-wrapper] [data-page-wrapper] > *",
          ),
        ]
          .filter((bar) => getComputedStyle(bar).position === "sticky")
          .map((bar) => bar.getBoundingClientRect())
          .filter((bar) => bar.top < view.top + view.height / 2)
          .map((bar) => bar.bottom),
      );
      const rows = [...main.querySelectorAll("li[aria-posinset]")]
        .filter((row) => row.closest("[inert]") === null)
        .map((row) => ({ row, box: row.getBoundingClientRect() }));
      const top = Math.min(
        ...rows.map(({ box }) => box.top).filter((at) => at >= bars - 1),
      );
      const followedBox = rows.find(
        ({ row }) => numberOf(row) === follows,
      )?.box;
      return {
        width: innerWidth,
        scrolledTo: main.scrollTop,
        firstRow: rows
          .filter(({ box }) => Math.abs(box.top - top) < 1)
          .map(({ row }) => numberOf(row)),
        isFollowedInView:
          followedBox !== undefined &&
          followedBox.bottom > bars &&
          followedBox.top < Math.min(view.bottom, innerHeight),
      };
    };
    const follows = wanted ?? look(undefined).firstRow[0] ?? 0;
    const { port1, port2 } = new MessageChannel();
    const laidOutAt = (): string =>
      `${String(innerWidth)} ${String(document.querySelector("main")?.clientWidth)}`;
    let drawnAt = laidOutAt();
    port1.onmessage = () => {
      if (laidOutAt() === drawnAt) {
        frames.push(look(follows));
      }
    };
    const frame = (): void => {
      drawnAt = laidOutAt();
      port2.postMessage(undefined);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return { frames, follows };
  }, followed);
  const framesAtThisSize = async (): Promise<readonly PaintedFrame[]> => {
    await expect
      .poll(() =>
        record.evaluate(({ frames }) => frames.at(-1)?.width === innerWidth),
      )
      .toBe(true);
    return record.evaluate(({ frames }) => frames);
  };
  await framesAtThisSize();
  return {
    followed: await record.evaluate(({ follows }) => follows),
    frames: framesAtThisSize,
  };
}

function sizeOf(page: Page): Size {
  const size = page.viewportSize();
  if (size === null) {
    throw new Error("the page has no size");
  }
  return size;
}

interface FirstRow {
  readonly number: number;
  readonly numbers: readonly number[];
}

async function firstRowOf(page: Page): Promise<FirstRow> {
  const bars = await bottomOfBars(page);
  const numbers = await page.getByRole("main").evaluate((main, above) => {
    const rows = [...main.querySelectorAll("li[aria-posinset]")]
      .filter((row) => row.closest("[inert]") === null)
      .map((row) => ({
        top: row.getBoundingClientRect().top,
        id: row.querySelector<HTMLElement>("[data-series-id]")?.dataset
          .seriesId,
      }))
      .filter(({ top }) => top >= above - 1);
    const top = Math.min(...rows.map((row) => row.top));
    return rows
      .filter((row) => Math.abs(row.top - top) < 1)
      .map(({ id }) => Number(id?.slice(-12)));
  }, bars);
  const [number = Number.NaN] = numbers;
  return { number, numbers };
}

/** The last cover in view whole that Unread lets through. */
async function lowestOdd(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => {
    const bottom = Math.min(main.getBoundingClientRect().bottom, innerHeight);
    const shown = [...main.querySelectorAll("li[aria-posinset]")]
      .filter((row) => row.getBoundingClientRect().bottom <= bottom - 90)
      .map((row) =>
        Number(
          row
            .querySelector<HTMLElement>("[data-series-id]")
            ?.dataset.seriesId?.slice(-12),
        ),
      )
      .filter((number) => number % 2 === 1);
    return shown.at(-1) ?? Number.NaN;
  });
}

/** A phone or tablet turned on its side, or a desktop window dragged narrower a little at a time. */
function sizesOnTheWay({ width, height }: Size, isMobile: boolean): Size[] {
  if (isMobile) {
    return [{ width: height, height: width }];
  }
  const steps = Math.floor((width - NARROWEST_WINDOW) / DRAG_STEP_PX);
  return Array.from({ length: steps }, (_, step) => ({
    width: width - (step + 1) * DRAG_STEP_PX,
    height,
  }));
}

async function resizeThrough(page: Page, sizes: Size[]): Promise<void> {
  for (const size of sizes) {
    await page.setViewportSize(size);
    await framesOrAMomentPassed(page);
  }
}

async function thereAndBack(page: Page, isMobile: boolean): Promise<void> {
  const from = sizeOf(page);
  const sizes = sizesOnTheWay(from, isMobile);
  await resizeThrough(page, sizes);
  await resizeThrough(page, [...sizes.slice(0, -1).reverse(), from]);
}

/** The frames painted at any other size, with the ones where the series was not in the first row or not in view. */
function lost(
  frames: readonly PaintedFrame[],
  isKept: (frame: PaintedFrame) => boolean,
): { readonly seen: number; readonly lost: readonly PaintedFrame[] } {
  const widths = new Set(frames.map(({ width }) => width));
  return {
    seen: widths.size,
    lost: frames.filter((frame) => !isKept(frame)),
  };
}

async function expectFirstRowKept(
  page: Page,
  { followed, frames }: Painted,
): Promise<void> {
  const found = lost(await frames(), ({ firstRow }) =>
    firstRow.includes(followed),
  );
  expect(found.seen).toBeGreaterThan(1);
  expect(found.lost).toEqual([]);
}

interface Layout {
  readonly name: string;
  readonly view: Partial<LibraryView>;
  readonly tabs?: boolean;
}

const LAYOUTS: readonly Layout[] = [
  { name: "a grid", view: {} },
  { name: "a list", view: { display: "list" } },
  { name: "a grid in groups", view: { groupBy: "creator" } },
  {
    name: "a list in groups",
    view: { groupBy: "creator", display: "list" },
  },
  { name: "a grid with tabs", view: {}, tabs: true },
  { name: "a list with tabs", view: { display: "list" }, tabs: true },
];

const PLACES = [
  { from: "under the bars", nudge: 0 },
  { from: "part of a row down", nudge: -PART_OF_A_COVER_PX },
];

/** Opens the Library and waits for its rows to be measured, since scrolling before that is undone by their taking their room. */
async function openLaidOut(
  page: Page,
  { view, tabs = false }: Omit<Layout, "name">,
): Promise<void> {
  storedView = { ...DEFAULT_LIBRARY_VIEW, ...view };
  hasTabs = tabs;
  await openLibrary(page);
  if (tabs) {
    await expect(page.getByRole("tab", { name: "Manga" })).toBeVisible();
  }
  await expect
    .poll(() =>
      page
        .getByRole("main")
        .evaluate((main) =>
          [...main.querySelectorAll<HTMLElement>(".virtual-rows")].every(
            ({ style }) => style.getPropertyValue("--rows-size") !== "",
          ),
        ),
    )
    .toBe(true);
}

/** Scrolls by where the series is among those of its own group, which has its rows in a list of its own, always from above, since WebKit takes a page scrolled up in a grouped library back down a row. */
async function scrollToSeries(
  page: Page,
  number: number,
  { view }: Pick<Layout, "view">,
): Promise<void> {
  if (view.groupBy === undefined) {
    await scrollToTop(page, number);
    return;
  }
  await expect
    .poll(() =>
      page.getByRole("main").evaluate(
        (main, { id, group, before, above, aRow }) => {
          const list = main.querySelectorAll("[data-library-cover-group] ul")[
            group
          ];
          const found = main
            .querySelector(`[data-series-id="${id}"]`)
            ?.closest("li");
          const room = list?.parentElement?.getBoundingClientRect();
          if (room === undefined) {
            return Number.POSITIVE_INFINITY;
          }
          const bars = Math.max(
            ...[
              ...main.querySelectorAll(
                ":scope > *, [data-page-wrapper] [data-page-wrapper] > *",
              ),
            ]
              .filter((bar) => getComputedStyle(bar).position === "sticky")
              .map((bar) => bar.getBoundingClientRect())
              .filter((bar) => bar.top < main.clientHeight / 2)
              .map((bar) => bar.bottom),
            main.getBoundingClientRect().top,
          );
          const top =
            found?.getBoundingClientRect().top ??
            room.top + room.height * before - aRow;
          main.scrollBy(0, top - bars - above);
          return found === undefined || found === null
            ? Number.POSITIVE_INFINITY
            : Math.abs(top - bars - above);
        },
        {
          id: LIBRARY[number - 1]?.id ?? "",
          group: Math.floor((number - 1) / EACH_WRITER_HAS),
          before: ((number - 1) % EACH_WRITER_HAS) / EACH_WRITER_HAS,
          above: ROOM_ABOVE_PX,
          aRow: A_ROW_OR_MORE_PX,
        },
      ),
    )
    .toBeLessThan(2);
  await framesOrAMomentPassed(page);
}

async function scrollToEnd(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByRole("main").evaluate((main) => {
      main.scrollTo(0, main.scrollHeight);
    });
    await expect(tile(page, LIBRARY.length)).toBeInViewport({ timeout: 500 });
  }).toPass();
  await framesOrAMomentPassed(page);
}

async function expectFollowedInView({ frames }: Painted): Promise<void> {
  const found = lost(
    await frames(),
    ({ isFollowedInView }) => isFollowedInView,
  );
  expect(found.seen).toBeGreaterThan(1);
  expect(found.lost).toEqual([]);
}

for (const layout of LAYOUTS) {
  for (const { from, nudge } of PLACES) {
    test(
      `keeps the first row's series of ${layout.name}, ${from}, on every frame of a turn or a resize, and back`,
      { tag: "@native" },
      async ({ page, isMobile }) => {
        await openLaidOut(page, layout);
        await scrollToSeries(page, DEEP + ROWS_INTO_A_GROUP, layout);
        await page.getByRole("main").evaluate((main, by) => {
          main.scrollBy(0, by);
        }, nudge);
        await framesOrAMomentPassed(page);
        const painted = await recordPainted(page);
        const before = await rowOf(page, painted.followed);

        for (let trip = 0; trip < ROUND_TRIPS; trip += 1) {
          await thereAndBack(page, isMobile);
        }

        await expectFirstRowKept(page, painted);
        await expectKept(page, { number: painted.followed, top: before.top });
      },
    );
  }

  test(
    `keeps the end of ${layout.name} in view through a turn or a resize`,
    { tag: "@native" },
    async ({ page, isMobile }) => {
      await openLaidOut(page, layout);
      await scrollToEnd(page);
      const painted = await recordPainted(page);

      await thereAndBack(page, isMobile);

      await expectFollowedInView(painted);
      await expect(tile(page, LIBRARY.length)).toBeInViewport();
    },
  );
}

interface Still {
  readonly name: string;
  readonly view: Partial<LibraryView>;
  readonly arrange: (page: Page) => Promise<void>;
  readonly shorterBy: (height: number) => number;
}

const ONE_PIXEL = () => 1;
const KEYBOARD = (height: number) => Math.round(height * 0.4);

async function scrollBy(page: Page, by: number): Promise<void> {
  await page.getByRole("main").evaluate((main, top) => {
    main.scrollBy(0, top);
  }, by);
  await framesOrAMomentPassed(page);
}

async function underTheContinueRow(page: Page): Promise<void> {
  await expect(
    page.getByRole("region", { name: "Continue reading" }),
  ).toBeVisible();
  await scrollBy(page, 20);
}

/** Puts the row on the very edge of the bars, the way it stands with one pixel of itself under them. */
async function onePixelUnderTheBars(page: Page): Promise<void> {
  await scrollToTop(page, DEEP);
  const { top } = await rowOf(page, DEEP);
  await scrollBy(page, top - (await bottomOfBars(page)) + 1);
}

/** Focuses the first cover that starts below the view, then scrolls until only its top shows. */
async function focusPeekingIn(page: Page): Promise<void> {
  await scrollToTop(page, DEEP);
  const distance = await page.getByRole("main").evaluate((main) => {
    const bottom = Math.min(main.getBoundingClientRect().bottom, innerHeight);
    const row = [...main.querySelectorAll("li[aria-posinset]")].find(
      (one) => one.getBoundingClientRect().top > bottom - 60,
    );
    row
      ?.querySelector<HTMLElement>("[data-pickable-link]")
      ?.focus({ preventScroll: true });
    return (row?.getBoundingClientRect().top ?? Number.NaN) - (bottom - 10);
  });
  await scrollBy(page, distance);
}

const STILL: readonly Still[] = (["grid", "list"] as const).flatMap(
  (display) => [
    {
      name: `the start of a ${display} under the Continue reading row`,
      view: { display, showsContinueRow: true },
      arrange: underTheContinueRow,
      shorterBy: ONE_PIXEL,
    },
    {
      name: `the start of a ${display} under the Continue reading row as a keyboard opens`,
      view: { display, showsContinueRow: true },
      arrange: underTheContinueRow,
      shorterBy: KEYBOARD,
    },
    {
      name: `a ${display} with one pixel of its row under the bars`,
      view: { display },
      arrange: onePixelUnderTheBars,
      shorterBy: ONE_PIXEL,
    },
    {
      name: `a ${display} whose focused cover shows only its top`,
      view: { display },
      arrange: focusPeekingIn,
      shorterBy: ONE_PIXEL,
    },
    {
      name: `a ${display} as a keyboard opens`,
      view: { display },
      arrange: (page: Page) => scrollToTop(page, DEEP),
      shorterBy: KEYBOARD,
    },
  ],
);

for (const { name, view, arrange, shorterBy } of STILL) {
  test(
    `leaves ${name} still as the window only grows shorter, and back`,
    { tag: "@native" },
    async ({ page }) => {
      await openLaidOut(page, { view });
      await arrange(page);
      const { width, height } = sizeOf(page);
      const painted = await recordPainted(page);
      const from = (await painted.frames()).at(-1)?.scrolledTo ?? Number.NaN;

      await resizeThrough(page, [
        { width, height: height - shorterBy(height) },
        { width, height },
      ]);

      const moved = (await painted.frames()).filter(
        ({ scrolledTo }) => Math.abs(scrolledTo - from) > 1,
      );
      expect(moved).toEqual([]);
    },
  );
}

test(
  "keeps the first row's series of a filtered list through a turn or a resize",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await pickReadState(page, "Unread");
    await expectListed(page, LIBRARY.length / 2);
    await closeFilterPanel(page);
    await scrollToTop(page, DEEP, (DEEP + 1) / 2);
    const painted = await recordPainted(page);

    await thereAndBack(page, isMobile);

    await expectFirstRowKept(page, painted);
  },
);

/** Scrolls as a busy phone can, with the timers a frame has set running once the scroll is told of but before its rows are drawn, and holds back every later one until they are let go. */
async function scrollAheadOfTimers(
  page: Page,
  by: number,
): Promise<{ readonly letTimersGo: () => Promise<void> }> {
  const timers = await page.getByRole("main").evaluateHandle(
    (main, distance) =>
      new Promise<{ readonly letGo: () => void }>((resolve) => {
        const setTimer = window.setTimeout.bind(window);
        const held: (() => void)[] = [];
        const runHeld = (): void => {
          for (const run of held.splice(0)) {
            run();
          }
        };
        const holding = (
          run: (...given: unknown[]) => void,
          delay = 0,
          ...given: unknown[]
        ): number => {
          if (delay > 0) {
            return setTimer(run, delay, ...given);
          }
          held.push(() => {
            run(...given);
          });
          return 0;
        };
        Object.assign(window, { setTimeout: holding });
        const letGo = (): void => {
          Object.assign(window, { setTimeout: setTimer });
          runHeld();
        };
        const scrollOn = (): void => {
          main.addEventListener(
            "scroll",
            () => {
              runHeld();
              resolve({ letGo });
            },
            { once: true },
          );
          main.scrollBy(0, distance);
        };
        main.addEventListener(
          "scroll",
          () => {
            requestAnimationFrame(() => requestAnimationFrame(scrollOn));
          },
          { once: true },
        );
        main.scrollBy(0, 1);
      }),
    by,
  );
  await framesOrAMomentPassed(page);
  return {
    letTimersGo: () =>
      timers.evaluate(({ letGo }) => {
        letGo();
      }),
  };
}

async function turnedOnce(page: Page, isMobile: boolean): Promise<void> {
  await resizeThrough(page, sizesOnTheWay(sizeOf(page), isMobile));
}

for (const layout of LAYOUTS.filter(({ view }) => view.display === undefined)) {
  test(
    `keeps the series of ${layout.name} left for its page, turned as soon as it is back`,
    { tag: "@native" },
    async ({ page, isMobile }) => {
      await openLaidOut(page, layout);
      await scrollToSeries(page, DEEP + ROWS_INTO_A_GROUP, layout);
      const { number } = await firstRowOf(page);
      await tile(page, number).locator("[data-pickable-link]").click();
      await expect(page).toHaveURL(/\/series\//u);
      await page.goBack();
      await expect(tile(page, number)).toBeInViewport();
      const painted = await recordPainted(page, number);

      await thereAndBack(page, isMobile);

      await expectFirstRowKept(page, painted);
    },
  );
}

for (const layout of LAYOUTS.filter(({ view }) => view.groupBy === undefined)) {
  test(
    `keeps the first row's series of ${layout.name} turned with a filter's answer on its way`,
    { tag: "@native" },
    async ({ page, isMobile }) => {
      await openLaidOut(page, layout);
      await openSortAndFilter(page);
      await scrollToSeries(page, DEEP, layout);
      const reply = Promise.withResolvers<undefined>();
      heldReply = reply.promise;
      await pickReadState(page, "Unread");
      await closeFilterPanel(page);
      await framesOrAMomentPassed(page);
      const painted = await recordPainted(page, DEEP);

      await turnedOnce(page, isMobile);
      reply.resolve(undefined);
      await expectListed(page, LIBRARY.length / 2);
      await framesOrAMomentPassed(page);

      await expectFirstRowKept(page, painted);
    },
  );

  test(
    `comes back to the first row's series of ${layout.name} turned while a filter lists nothing`,
    { tag: "@native" },
    async ({ page, isMobile }) => {
      await openLaidOut(page, layout);
      await openSortAndFilter(page);
      await scrollToSeries(page, DEEP, layout);
      const { number } = await firstRowOf(page);
      await pickReadState(page, "Read");
      await expect(tile(page, number)).toHaveCount(0);

      await turnedOnce(page, isMobile);
      if (!(await filterPanel(page).isVisible())) {
        await openSortAndFilter(page);
      }
      await pickReadState(page, "Any");
      await expectListed(page, LIBRARY.length);

      await expect
        .poll(async () => (await firstRowOf(page)).numbers)
        .toContain(number);
    },
  );
}

test(
  "keeps the first row's series through a turn when timers ran late as it was scrolled to",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await scrollToTop(page, DEEP);
    const { letTimersGo } = await scrollAheadOfTimers(page, -FAR_PX);
    await letTimersGo();
    await framesOrAMomentPassed(page);
    const { number } = await firstRowOf(page);

    await turnedOnce(page, isMobile);

    await expect
      .poll(async () => (await firstRowOf(page)).numbers)
      .toContain(number);
  },
);

test(
  "comes back to the first row's series turned while a filter lists nothing when timers ran late",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    const { letTimersGo } = await scrollAheadOfTimers(page, FAR_PX);
    const { number } = await firstRowOf(page);
    await pickReadState(page, "Read");
    await expect(tile(page, number)).toHaveCount(0);
    await letTimersGo();

    await turnedOnce(page, isMobile);
    if (!(await filterPanel(page).isVisible())) {
      await openSortAndFilter(page);
    }
    await pickReadState(page, "Any");
    await expectListed(page, LIBRARY.length);

    await expect
      .poll(async () => (await firstRowOf(page)).numbers)
      .toContain(number);
  },
);

test(
  "shows a low cover opened with a filter's answer on its way once back, turned on its page",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await openSortAndFilter(page);
    await scrollToTop(page, DEEP);
    const reply = Promise.withResolvers<undefined>();
    heldReply = reply.promise;
    await pickReadState(page, "Unread");
    await closeFilterPanel(page);
    await scrollBy(page, A_ROW_OR_MORE_PX);
    const opened = await lowestOdd(page);
    await tile(page, opened).locator("[data-pickable-link]").click();
    await expect(page).toHaveURL(/\/series\//u);
    await turnedOnce(page, isMobile);

    await page.goBack();
    reply.resolve(undefined);
    await expectListed(page, LIBRARY.length / 2);

    await expect(tile(page, opened)).toBeInViewport({ ratio: 0.5 });
  },
);

test(
  "keeps the first row's series and what is picked through a turn or a resize",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await scrollToTop(page, DEEP);
    await tile(page, DEEP)
      .locator("[data-pickable-link]")
      .dispatchEvent("click", { ctrlKey: true, metaKey: true });
    const picked = tile(page, DEEP).getByRole("checkbox");
    await expect(picked).toBeChecked();
    await scrollToTop(page, DEEP);
    const painted = await recordPainted(page);

    await thereAndBack(page, isMobile);

    await expectFirstRowKept(page, painted);
    await expect(picked).toBeChecked();
  },
);

test(
  "keeps a cover focused from the keyboard in view through a turn or a resize",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await scrollToTop(page, DEEP);
    const columns = (await rowOf(page, DEEP)).numbers.length;
    const focused = DEEP + columns;
    await tile(page, focused).locator("[data-pickable-link]").focus();
    await page.keyboard.press("ArrowRight");
    const link = tile(page, focused + 1).locator("[data-pickable-link]");
    await expect(link).toBeFocused();
    await framesOrAMomentPassed(page);
    const painted = await recordPainted(page, focused + 1);

    await thereAndBack(page, isMobile);

    const found = lost(
      await painted.frames(),
      ({ isFollowedInView }) => isFollowedInView,
    );
    expect(found.seen).toBeGreaterThan(1);
    expect(found.lost).toEqual([]);
    await expect(link).toBeFocused();
  },
);

test(
  "stays where the reader scrolls to between two resizes",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await scrollToTop(page, DEEP);
    const from = sizeOf(page);
    const sizes = sizesOnTheWay(from, isMobile);
    await resizeThrough(page, sizes);
    await scrollToTop(page, DEEP + 120);
    await untilUnhurried(page);
    const painted = await recordPainted(page);

    await resizeThrough(page, [from]);

    await expectFirstRowKept(page, painted);
  },
);
