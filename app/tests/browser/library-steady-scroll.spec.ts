import type { Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import {
  closeFilterPanel,
  filterPanel,
  pickReadState,
} from "./deep-library.ts";
import {
  expect,
  fakeAppInfo,
  framesOrAMomentPassed,
  framesPassed,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { slowTheCpu } from "./library-frames.ts";
import { sampleSeries } from "./series-catalog.ts";
import { jumpPartway, strayCovers } from "./steady-scroll.ts";
import { devToolsFinger } from "./touch-finger.ts";
import { TWO_LINES, UnevenLibrary } from "./uneven-library.ts";
import { choose, openViewOptions } from "./view-options.ts";

const TITLES_COME_EVERY = 40;
const LONG_ONES_IN_A_ROW = 12;
const SHORT_FROM_THE_START = 60;

/** Runs of long titles among short ones, none of them among the first covers drawn. */
const LIBRARY = sampleSeries(600).map((series) => ({
  ...series,
  title:
    series.localNumber > SHORT_FROM_THE_START &&
    series.localNumber % TITLES_COME_EVERY < LONG_ONES_IN_A_ROW
      ? `${TWO_LINES} ${String(series.localNumber)}`
      : `Tale ${String(series.localNumber)}`,
}));
const WRITTEN: Partial<Record<string, typeof LIBRARY>> = {
  "Author A": LIBRARY.slice(0, 180),
  "Author B": LIBRARY.slice(180, 320),
  "Author C": LIBRARY.slice(320, 440),
};
const DOWN = { px: 300, count: 40 };
const UP = { px: -300, count: 44 };
const PARTWAY = 0.5;
const WITHIN_REACH_OF_THE_START = 0.25;
const PAGE_READ_MS = 100;

const library = new UnevenLibrary({ series: LIBRARY, written: WRITTEN });

test.beforeEach(() => {
  library.reset({ series: LIBRARY, written: WRITTEN });
});

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("main").locator("li [data-series-id]").first(),
  ).toBeVisible();
  await framesPassed(page);
}

async function strayBothWays(page: Page) {
  return {
    up: await strayCovers(page, { ...UP, count: 12 }),
    down: await strayCovers(page, { ...DOWN, count: 16 }),
  };
}

const STEADY = { up: [], down: [] };

async function goBack(page: Page): Promise<void> {
  await page.goBack();
  await expect(
    page.getByRole("main").locator("li [data-series-id]").first(),
  ).toBeVisible();
  await framesOrAMomentPassed(page);
}

/** Opens a series in the middle of the screen, away from the bars at either end. */
async function openCoverInView(
  page: Page,
): Promise<{ readonly id: string; readonly top: number }> {
  const id = await page.getByRole("main").evaluate((main) => {
    const view = main.getBoundingClientRect();
    const middle = view.top + view.height / 2;
    const link = [
      ...main.querySelectorAll<HTMLAnchorElement>("li [data-pickable-link]"),
    ].find((cell) => cell.getBoundingClientRect().bottom > middle);
    return link?.closest<HTMLElement>("[data-series-id]")?.dataset.seriesId;
  });
  if (id === undefined) {
    throw new Error("no cover in the middle of the screen");
  }
  const top = await topOf(page, id);
  await page
    .locator(`main [data-series-id="${id}"] [data-pickable-link]`)
    .dispatchEvent("click");
  await expect(page).toHaveURL(/\/series\//u);
  return { id, top };
}

function topOf(page: Page, id: string): Promise<number> {
  return page
    .getByRole("main")
    .evaluate(
      (main, series) =>
        main
          .querySelector(`[data-series-id="${series}"]`)
          ?.getBoundingClientRect().top ?? Number.NaN,
      id,
    );
}

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({
      platform,
      backend: { ...library.backend(), appInfo: () => fakeAppInfo(platform) },
    });

    test("moves the covers by just what is scrolled down", async ({ page }) => {
      await openLibrary(page);

      expect(await strayCovers(page, DOWN)).toEqual([]);
    });

    test("moves them by just what is scrolled up through covers never drawn, to the first", async ({
      page,
    }) => {
      await openLibrary(page);
      const main = page.getByRole("main");
      const first = main.locator('li[aria-posinset="1"]');
      const topAtFirst = (await first.boundingBox())?.y;
      await jumpPartway(page, WITHIN_REACH_OF_THE_START);

      const stray = await strayCovers(page, UP);

      expect(stray).toEqual([]);
      expect(await main.evaluate(({ scrollTop }) => scrollTop)).toBe(0);
      expect((await first.boundingBox())?.y).toBeCloseTo(
        topAtFirst ?? Number.NaN,
        0,
      );
    });

    test("moves them by just that both ways from partway down", async ({
      page,
    }) => {
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);

      expect(await strayBothWays(page)).toEqual(STEADY);
    });

    test("moves them by just that after coming back to them", async ({
      page,
    }) => {
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);
      await strayCovers(page, { ...UP, count: 12 });
      const { id: opened, top } = await openCoverInView(page);

      await goBack(page);

      await expect(
        page.locator(`main [data-series-id="${opened}"]`),
      ).toBeInViewport();
      expect(Math.abs((await topOf(page, opened)) - top)).toBeLessThanOrEqual(
        1,
      );
      expect(await strayBothWays(page)).toEqual(STEADY);
    });

    test("leaves them where they are as something above them grows", async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === "webkit",
        "WebKit lets the page move along with what grows above it",
      );
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);
      await strayCovers(page, { ...UP, count: 5 });
      const cover = page
        .getByRole("main")
        .locator("li:nth-last-child(20) [data-series-id]");
      const before = await cover.evaluate(
        (cell) => cell.getBoundingClientRect().top,
      );

      await page.getByRole("main").evaluate((main) => {
        const grown = document.createElement("div");
        grown.style.blockSize = "120px";
        main.querySelector(".virtual-rows")?.before(grown);
      });
      await framesOrAMomentPassed(page);

      expect(
        await cover.evaluate((cell) => cell.getBoundingClientRect().top),
      ).toBeCloseTo(before, 0);
    });

    test("moves them by just that after a filter", async ({ page }) => {
      await openLibrary(page);
      await openSortAndFilter(page);
      await jumpPartway(page, PARTWAY);

      await pickReadState(page, "Unread");
      await expect(
        page.locator('main li[aria-setsize="400"]').first(),
      ).toBeAttached();
      await closeFilterPanel(page);
      await expect(filterPanel(page)).toHaveCount(0);

      expect(await strayBothWays(page)).toEqual(STEADY);
    });

    test("moves them by just that while picking some", async ({ page }) => {
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);
      await strayCovers(page, { ...UP, count: 5 });
      await page
        .getByRole("main")
        .locator("li:nth-last-child(20) [data-pickable-link]")
        .dispatchEvent("click", { ctrlKey: true, metaKey: true });
      await settle(page.getByRole("main"));

      expect({
        up: await strayCovers(page, { ...UP, count: 6 }),
        down: await strayCovers(page, { ...DOWN, count: 8 }),
      }).toEqual(STEADY);
    });

    test("moves them by just that after the window turns", async ({ page }) => {
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);
      await strayCovers(page, { ...UP, count: 5 });
      const { width, height } = viewportOf(page);

      await page.setViewportSize({ width: height, height: width });
      await framesOrAMomentPassed(page);

      expect(await strayBothWays(page)).toEqual(STEADY);
    });

    test("moves them by just that through creators", async ({ page }) => {
      library.view = { ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" };
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);

      expect(await strayBothWays(page)).toEqual(STEADY);
    });

    test("moves them by just that once they are grouped another way", async ({
      page,
    }) => {
      library.view = { ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" };
      await openLibrary(page);
      await jumpPartway(page, PARTWAY);
      const options = await openViewOptions(page);
      await choose(
        options.getByRole("radiogroup", { name: "Group by" }),
        "None",
      );
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-library-cover-group]")).toHaveCount(0);
      await jumpPartway(page, PARTWAY);

      expect(await strayBothWays(page)).toEqual(STEADY);
    });

    test("leaves the next creator where it is as more of one's series come", async ({
      page,
    }) => {
      library.view = { ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" };
      await openLibrary(page);
      const second = page.locator(
        '[data-library-cover-group="writer:Author B"]',
      );
      await second.evaluate((group) => {
        group.scrollIntoView();
      });
      await framesPassed(page);
      const before = await second.evaluate(
        (group) => group.getBoundingClientRect().top,
      );

      const stray = await strayCovers(page, { px: -100, count: 20 });

      expect(stray).toEqual([]);
      const after = await second.evaluate(
        (group) => group.getBoundingClientRect().top,
      );
      expect(after - before).toBeCloseTo(2000, 0);
    });

    test("draws the end of a creator's series in place as it comes", async ({
      page,
    }) => {
      library.view = { ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" };
      await openLibrary(page);
      library.readsTakeMs = PAGE_READ_MS;
      const second = page.locator(
        '[data-library-cover-group="writer:Author B"]',
      );
      const frames = await recordFrames(page);

      await second.evaluate((group) => {
        const main = group.closest("main");
        main?.scrollBy({
          top: group.getBoundingClientRect().top - main.clientHeight / 2,
          behavior: "instant",
        });
      });

      const last = page.locator(
        '[data-library-cover-group="writer:Author A"] li[aria-posinset="180"] [data-series-id]',
      );
      await expect(last).toBeInViewport();
      await framesPassed(page);
      const seen = await frames();
      const id = (await last.getAttribute("data-series-id")) ?? "";
      expect(seen.at(-1)?.covers).toHaveProperty([id]);
      expect(straysAmong(seen)).toEqual([]);
    });
  });
}

interface FlungFrame {
  readonly scrollTop: number;
  readonly covers: Readonly<Partial<Record<string, number>>>;
}

/** Notes after every frame drawn where the page and the covers on it are. */
async function recordFrames(
  page: Page,
): Promise<() => Promise<readonly FlungFrame[]>> {
  const frames = await page.getByRole("main").evaluateHandle((main) => {
    const seen: FlungFrame[] = [];
    const note = (): void => {
      const view = main.getBoundingClientRect();
      seen.push({
        scrollTop: main.scrollTop,
        covers: Object.fromEntries(
          [...main.querySelectorAll<HTMLElement>("li [data-series-id]")]
            .map((cell) => ({ cell, box: cell.getBoundingClientRect() }))
            .filter(({ box }) => box.bottom > view.top && box.top < view.bottom)
            .map(({ cell, box }) => [cell.dataset.seriesId ?? "", box.top]),
        ),
      });
    };
    const drawn = new MessageChannel();
    drawn.port1.onmessage = note;
    const frame = (): void => {
      drawn.port2.postMessage(undefined);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return seen;
  });
  return () => frames.evaluate((seen) => seen);
}

function straysAmong(frames: readonly FlungFrame[]): readonly string[] {
  return frames.slice(1).flatMap((now, index) => {
    const before = frames[index];
    const by = now.scrollTop - (before?.scrollTop ?? now.scrollTop);
    return Object.entries(now.covers).flatMap(([id, top]) => {
      const was = before?.covers[id];
      return was === undefined ||
        top === undefined ||
        Math.abs(was - top - by) <= 1
        ? []
        : [
            `${String(Number(id.slice(-12)))} moved ${String(was - top)} px for ${String(by)}`,
          ];
    });
  });
}

test.describe("under a finger, on a busy phone", () => {
  const FLINGS = 6;
  const FLING_PX = 420;

  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "only Chromium takes touches and a slower processor from a test",
  );
  test.use({
    platform: "android",
    hasTouch: true,
    backend: { ...library.backend(), appInfo: () => fakeAppInfo("android") },
  });

  for (const { way, share, by } of [
    { way: "down from partway", share: 0.3, by: -FLING_PX },
    { way: "up from partway", share: PARTWAY, by: FLING_PX },
  ]) {
    test(`moves the covers by just what is flung, ${way}`, async ({ page }) => {
      await openLibrary(page);
      await jumpPartway(page, share);
      const session = await slowTheCpu(page);
      const { width, height } = viewportOf(page);
      const scrolledFrom = await page
        .getByRole("main")
        .evaluate(({ scrollTop }) => scrollTop);
      const frames = await recordFrames(page);

      for (let fling = 0; fling < FLINGS; fling += 1) {
        const finger = await devToolsFinger(
          page,
          { x: width / 2, y: height / 2 - by / 2 },
          { steps: 6 },
        );
        await finger.to(0, by);
        await finger.release();
        await framesOrAMomentPassed(page);
      }
      await framesOrAMomentPassed(page);

      const seen = await frames();
      await session.detach();
      const scrolledTo = seen.at(-1)?.scrollTop ?? scrolledFrom;
      expect(Math.abs(scrolledTo - scrolledFrom)).toBeGreaterThan(FLING_PX * 3);
      expect(straysAmong(seen)).toEqual([]);
    });
  }
});
