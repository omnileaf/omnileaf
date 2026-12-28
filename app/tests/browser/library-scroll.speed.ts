import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { fakeProtocolPath } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { COVER_WIDTH, serveCovers } from "./served-covers.ts";

const TEN_THOUSAND = 10_000;
const FRAMES = 300;
const SCROLL_PER_FRAME_PX = 40;
const FRAME_BUDGET_MS = 1000 / 60;
const DROPPED_FRAME_MS = FRAME_BUDGET_MS * 1.5;
const MOST_DROPPED_FRAMES = 5;
const TIMED_PASSES = 3;

declare global {
  interface Window {
    __loadedCovers?: Set<string>;
  }
}

const CATALOG = sampleSeries(TEN_THOUSAND).map((series, index) => ({
  ...series,
  cover: `thumb/v1/0190a3e4-0000-8000-8000-000000000001/${String(index + 1)}/1`,
}));

let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;

test.beforeEach(async ({ page }) => {
  await serveCovers(page);
  await page.addInitScript((width) => {
    document.addEventListener(
      "load",
      ({ target }) => {
        if (
          target instanceof HTMLImageElement &&
          target.naturalWidth === width
        ) {
          window.__loadedCovers?.add(target.src);
        }
      },
      { capture: true },
    );
  }, COVER_WIDTH);
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => CATALOG),
    libraryView: () => storedView,
  },
});

interface Scrolled {
  readonly framesPerSecond: number;
  readonly droppedFrames: number;
  readonly withoutCover: readonly string[];
}

interface CoversSeen {
  readonly loaded: readonly string[];
  readonly onScreen: readonly {
    readonly series: string | undefined;
    readonly isDrawn: boolean;
  }[];
}

function coversSeen(page: Page): Promise<CoversSeen> {
  return page.evaluate(
    (width) => ({
      loaded: [...(window.__loadedCovers ?? [])],
      onScreen: [
        ...document.querySelectorAll<HTMLElement>("main [data-series-id]"),
      ].flatMap((cell) => {
        const image = cell.querySelector("img");
        const { top, bottom } = (image ?? cell).getBoundingClientRect();
        return bottom > 0 && top < innerHeight
          ? [
              {
                series: cell.dataset.seriesId,
                isDrawn:
                  image !== null &&
                  image.complete &&
                  image.naturalWidth === width &&
                  image.checkVisibility({ opacityProperty: true }),
              },
            ]
          : [];
      }),
    }),
    COVER_WIDTH,
  );
}

/** The series a pass scrolled past without their cover having loaded during it. */
async function passedWithoutCover(page: Page): Promise<readonly string[]> {
  const { loaded, onScreen } = await coversSeen(page);
  const passed = CATALOG.findIndex(({ id }) => id === onScreen[0]?.series);
  expect(passed, "series scrolled past").toBeGreaterThan(0);
  const covers = new Set(loaded.map((src) => fakeProtocolPath(src, "omni")));
  return CATALOG.slice(0, passed)
    .filter(({ cover }) => !covers.has(cover))
    .map(({ title }) => title);
}

async function undrawnOnScreen(page: Page): Promise<readonly string[]> {
  const { onScreen } = await coversSeen(page);
  const undrawn = new Set(
    onScreen.filter(({ isDrawn }) => !isDrawn).map(({ series }) => series),
  );
  return CATALOG.filter(({ id }) => undrawn.has(id)).map(({ title }) => title);
}

/** The passes that loaded every cover they scrolled past, since a stall can keep one pass from loading its last few. */
function passesWithEveryCover(
  passes: readonly Scrolled[],
): readonly Scrolled[] {
  const whole = passes.filter(({ withoutCover }) => withoutCover.length === 0);
  const missing = passes.flatMap(({ withoutCover }) => withoutCover);
  expect(
    whole.length === 0 ? [...new Set(missing)] : [],
    "every pass left out covers, those of",
  ).toEqual([]);
  return whole;
}

function scrollFrameByFrame(
  page: Page,
  frames: number,
  stepPx: number,
): Promise<readonly number[]> {
  return page.evaluate(
    ([count, step]) =>
      new Promise<number[]>((resolve) => {
        const main = document.querySelector("main");
        const intervals: number[] = [];
        let last: number | undefined;
        const frame = (now: number): void => {
          if (last !== undefined) {
            intervals.push(now - last);
          }
          last = now;
          main?.scrollBy(0, step);
          if (intervals.length < count) {
            requestAnimationFrame(frame);
          } else {
            resolve(intervals);
          }
        };
        requestAnimationFrame(frame);
      }),
    [frames, stepPx] as const,
  );
}

async function scrollOnce(page: Page): Promise<Scrolled> {
  await page.evaluate(() => {
    window.__loadedCovers = new Set();
    document.querySelector("main")?.scrollTo(0, 0);
  });
  const intervals = await scrollFrameByFrame(page, FRAMES, SCROLL_PER_FRAME_PX);

  const elapsed = intervals.reduce((sum, interval) => sum + interval, 0);
  return {
    framesPerSecond: (intervals.length * 1000) / elapsed,
    droppedFrames: intervals.filter((interval) => interval > DROPPED_FRAME_MS)
      .length,
    withoutCover: await passedWithoutCover(page),
  };
}

/** A stall on a shared runner only adds dropped frames, so the pass that dropped the fewest is the closest to the real cost. */
function smoothest(passes: readonly Scrolled[]): Scrolled {
  return passes.reduce((best, pass) =>
    pass.droppedFrames < best.droppedFrames ? pass : best,
  );
}

async function scrollThrough(
  page: Page,
  display: LibraryDisplay,
): Promise<readonly Scrolled[]> {
  storedView = { ...DEFAULT_LIBRARY_VIEW, display };
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem").first(),
  ).toBeVisible();

  await scrollOnce(page);
  const passes: Scrolled[] = [];
  for (let pass = 0; pass < TIMED_PASSES; pass += 1) {
    passes.push(await scrollOnce(page));
  }
  await expect
    .poll(() => undrawnOnScreen(page), "covers on screen never drawn, those of")
    .toEqual([]);
  return passes;
}

for (const display of ["grid", "compact", "list"] as const) {
  test(`scrolls the first ${String(FRAMES * SCROLL_PER_FRAME_PX)} px of the ${display} of ten thousand series dropping at most ${String(MOST_DROPPED_FRAMES)} of ${String(FRAMES)} frames`, async ({
    page,
  }) => {
    const passes = await scrollThrough(page, display);
    const scrolled = smoothest(passesWithEveryCover(passes));

    const description = `fewest dropped of the passes that loaded every cover: ${scrolled.framesPerSecond.toFixed(1)} fps, ${String(scrolled.droppedFrames)} of ${String(FRAMES)} frames dropped; every pass dropped ${passes.map((pass) => String(pass.droppedFrames)).join(", ")}`;
    test.info().annotations.push({ type: "scrolling", description });
    expect(scrolled.droppedFrames, description).toBeLessThanOrEqual(
      MOST_DROPPED_FRAMES,
    );
  });
}
