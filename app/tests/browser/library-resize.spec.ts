import type { Page } from "@playwright/test";

import {
  type LibraryFilter,
  type LibraryListing,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  closeFilterPanel,
  expectKept,
  expectListed,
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
  test,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(600);
const DEEP = 301;
const NARROWEST_WINDOW = 700;
const DRAG_STEP_PX = 45;
const PART_OF_A_COVER_PX = 70;

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;

function listed(filter: LibraryFilter) {
  return filter.started === "any"
    ? LIBRARY
    : LIBRARY.filter(({ localNumber }) => localNumber % 2 === 1);
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: (after, listing) =>
      pagedSeries(() => listed(listing.filter))(after, listing),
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
});

interface Size {
  readonly width: number;
  readonly height: number;
}

/** A frame as it was painted: the series of the first row the bars leave whole, and where the one followed stood. */
interface PaintedFrame {
  readonly width: number;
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
        return { width: innerWidth, firstRow: [], isFollowedInView: false };
      }
      const view = main.getBoundingClientRect();
      const bars = Math.max(
        view.top,
        ...[...main.children]
          .filter((bar) => getComputedStyle(bar).position === "sticky")
          .map((bar) => bar.getBoundingClientRect())
          .filter((bar) => bar.top < view.top + view.height / 2)
          .map((bar) => bar.bottom),
      );
      const rows = [...main.querySelectorAll("li[aria-posinset]")].map(
        (row) => ({ row, box: row.getBoundingClientRect() }),
      );
      const top = Math.min(
        ...rows.map(({ box }) => box.top).filter((at) => at >= bars - 1),
      );
      const followedBox = rows.find(
        ({ row }) => numberOf(row) === follows,
      )?.box;
      return {
        width: innerWidth,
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

const PLACES = [
  { from: "under the bars", nudge: 0 },
  { from: "part of a row down", nudge: -PART_OF_A_COVER_PX },
];

for (const { from, nudge } of PLACES) {
  test(
    `keeps the first row's series, ${from}, on every frame of a turn or a resize, and back`,
    { tag: "@native" },
    async ({ page, isMobile }) => {
      await openLibrary(page);
      await scrollToTop(page, DEEP);
      await page.getByRole("main").evaluate((main, by) => {
        main.scrollBy(0, by);
      }, nudge);
      await framesOrAMomentPassed(page);
      const painted = await recordPainted(page);
      const before = await rowOf(page, painted.followed);

      await thereAndBack(page, isMobile);

      await expectFirstRowKept(page, painted);
      await expectKept(page, { number: painted.followed, top: before.top });
    },
  );
}

test(
  "keeps the end of the list in view through a turn or a resize",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await openLibrary(page);
    await expect(async () => {
      await page.getByRole("main").evaluate((main) => {
        main.scrollTo(0, main.scrollHeight);
      });
      await expect(tile(page, LIBRARY.length)).toBeInViewport();
    }).toPass();
    await framesOrAMomentPassed(page);
    const painted = await recordPainted(page);

    await thereAndBack(page, isMobile);

    const found = lost(
      await painted.frames(),
      ({ isFollowedInView }) => isFollowedInView,
    );
    expect(found.seen).toBeGreaterThan(1);
    expect(found.lost).toEqual([]);
    await expect(tile(page, LIBRARY.length)).toBeInViewport();
  },
);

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
    await framesOrAMomentPassed(page);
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
