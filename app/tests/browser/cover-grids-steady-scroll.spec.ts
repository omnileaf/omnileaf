import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesOrAMomentPassed,
  test,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";
import { jumpPartway, strayCovers } from "./steady-scroll.ts";

const LONG = "A Much Longer Title That Needs Two Lines";
const SHORT_FROM_THE_START = 60;
const PARTWAY = 0.5;
const UP = { px: -300, count: 15 };
const DOWN = { px: 300, count: 25 };
const STEADY = { down: [], up: [], downAgain: [] };

const LIBRARY = sampleSeries(400).map((series) => ({
  ...series,
  title:
    series.localNumber > SHORT_FROM_THE_START && series.localNumber % 40 < 12
      ? `${LONG} ${String(series.localNumber)}`
      : `Tale ${String(series.localNumber)}`,
}));

/** Some volumes are one book and others hold chapters, which their covers count. */
const VOLUMES: readonly ShelvedBook[] = Array.from(
  { length: 240 },
  (_, index) => index + 1,
).flatMap((volume) =>
  volume > SHORT_FROM_THE_START && volume % 9 < 3
    ? chapters(volume * 10, volume * 10 + 1).map((chapter) => ({
        ...chapter,
        volume,
      }))
    : volumes(volume),
);

const BACKEND = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  librarySearch: (after) => {
    const from = after === null ? 0 : Number(after);
    return {
      series: foundByTitle(LIBRARY.slice(from, from + 50)),
      next: from + 50 < LIBRARY.length ? String(from + 50) : null,
    };
  },
} satisfies FakeBackend;

test.use({
  platform: async ({ isMobile, browserName }, use) => {
    await use(
      isMobile ? (browserName === "webkit" ? "ios" : "android") : "linux",
    );
  },
});

function firstItem(page: Page) {
  return page.getByRole("main").locator("li[aria-posinset]").first();
}

async function strayAllWays(page: Page) {
  await expect(firstItem(page)).toBeVisible();
  await framesOrAMomentPassed(page);
  const down = await strayCovers(page, DOWN);
  await jumpPartway(page, PARTWAY);
  return {
    down,
    up: await strayCovers(page, UP),
    downAgain: await strayCovers(page, { ...DOWN, count: 15 }),
  };
}

test.describe("with series of different titles", () => {
  test.use({ backend: BACKEND });

  test("moves the covers found by just what is scrolled", async ({ page }) => {
    await page.goto("/search?q=tale");

    expect(await strayAllWays(page)).toEqual(STEADY);
  });

  test("moves the covers by just what is scrolled while picking some", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(firstItem(page)).toBeVisible();
    await jumpPartway(page, PARTWAY);
    await strayCovers(page, UP);
    await page
      .getByRole("main")
      .locator("li:nth-last-child(20) [data-pickable-link]")
      .dispatchEvent("click", { ctrlKey: true, metaKey: true });
    await framesOrAMomentPassed(page);

    expect({
      up: await strayCovers(page, UP),
      down: await strayCovers(page, DOWN),
    }).toEqual({ up: [], down: [] });
  });
});

test.describe("a long series", () => {
  test.use({ backend: new SectionShelf(VOLUMES).backend() });

  test("moves its volumes by just what is scrolled", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);

    expect(await strayAllWays(page)).toEqual(STEADY);
  });
});
