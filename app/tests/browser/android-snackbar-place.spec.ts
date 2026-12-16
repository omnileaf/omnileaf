import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const GAP = 16;
const GESTURE_INSET = "24px";
const GESTURE_INSET_PX = 24;
const AWAY_TITLE = "The Harbour Letters";
const CATALOG = sampleSeries(2).map((series, index) =>
  index === 1 ? { ...series, title: AWAY_TITLE, isConnected: false } : series,
);
const TEXT_SIZES = [
  { name: "the default text size", scale: 1 },
  { name: "the largest text size", scale: LARGEST_TEXT_SCALE },
] as const;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryTags: () => [{ name: "Letters", seriesCount: 1 }],
    librarySeries: () => ({ series: CATALOG, next: null }),
    librarySearch: () => ({ series: foundByTitle(CATALOG), next: null }),
    librarySearchCount: () => CATALOG.length,
    librarySearchChapters: () => ({ hits: [], next: null, count: 0 }),
  },
});

function snackbar(page: Page, words: string): Locator {
  return page
    .locator("[data-sonner-toast]")
    .filter({ hasText: words })
    .locator(":scope > div");
}

async function giveTheScreenAGestureInset(page: Page): Promise<void> {
  await page.evaluate((inset) => {
    document.documentElement.style.setProperty("--system-inset-bottom", inset);
  }, GESTURE_INSET);
}

test.describe(
  "where an Android phone's snackbar sits",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
    });

    for (const { name, scale } of TEXT_SIZES) {
      test(`sits 16px above the navigation bar at ${name}`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        await page.goto("/settings/library/tags");
        await page.getByRole("button", { name: "Delete Letters" }).click();
        const card = snackbar(page, "Letters deleted");
        await expect(card).toBeVisible();
        await settle(card.locator(".."));

        const box = await boxOf(card);
        const navigation = await boxOf(
          page.getByRole("navigation", { name: "Main" }),
        );

        expect(navigation.y - (box.y + box.height)).toBeCloseTo(GAP, 0);
      });

      test(`sits 16px above the gesture inset on a page with no navigation bar at ${name}`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        await page.goto("/search");
        await giveTheScreenAGestureInset(page);
        await page
          .getByRole("main")
          .getByRole("searchbox", { name: "Search your library" })
          .fill("harbour");
        await page
          .getByRole("button", { name: new RegExp(`^${AWAY_TITLE}`) })
          .click();
        const card = snackbar(page, `${AWAY_TITLE} isn’t connected`);
        await expect(card).toBeVisible();
        await settle(card.locator(".."));

        const box = await boxOf(card);

        expect(viewportOf(page).height - (box.y + box.height)).toBeCloseTo(
          GESTURE_INSET_PX + GAP,
          0,
        );
      });
    }
  },
);
