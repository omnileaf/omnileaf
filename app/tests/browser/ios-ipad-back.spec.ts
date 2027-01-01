import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn } from "./screens.ts";

const TARGET = 44;
const SERIES = `/series/${sampleSeriesId(4)}`;
const VOLUME = `/series/${sampleSeriesId(21)}/volume/1`;
const CREATOR = `/creator/Author%20A?from=${sampleSeriesId(4)}`;

const PAGES = [
  ["a series page", SERIES, "Back to the library"],
  ["a volume page", VOLUME, /^Back to /],
  ["a creator's page", CREATOR, "Back to Sample Series 04"],
] as const;

testOnlyInItsWebview("ios");
test.use({
  backend: sampleLibraryOn("ios"),
});
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

function back(page: Page, name: string | RegExp): Locator {
  return page.getByRole("main").getByRole("link", { name });
}

for (const [shown, path, name] of PAGES) {
  test(`goes back from ${shown} by a round chevron on the page's own edge`, async ({
    page,
  }) => {
    await page.goto(path);
    const link = back(page, name).first();
    await expect(link).toBeVisible();
    const box = await boxOf(link);
    const edge = await page
      .getByRole("main")
      .evaluate((main) => parseFloat(getComputedStyle(main).paddingLeft));

    expect([box.width, box.height]).toEqual([TARGET, TARGET]);
    expect(box.x).toBeCloseTo(edge, 0);
    await expect(link).toHaveText("");
    await expect(link.locator("[data-icon=chevron-left]")).toBeVisible();
  });
}

test("stands the series page's Back where Settings pages have theirs", async ({
  page,
}) => {
  await page.goto(SERIES);
  const onSeries = await boxOf(back(page, "Back to the library"));

  await page.goto("/settings/about/licences");
  const onSettings = await boxOf(back(page, "Back to About"));

  expect(onSeries.y).toBeCloseTo(onSettings.y, 0);
  expect(onSeries.height).toBeCloseTo(onSettings.height, 0);
});

test("leaves the scrolled series page's title out from under the tabs", async ({
  page,
}) => {
  await page.goto(SERIES);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await expect(
    page.getByRole("main").locator("header").first().locator("> span"),
  ).toHaveText("");
});
