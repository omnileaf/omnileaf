import type { Locator } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(3);
const WORD_INSET = 14;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

function wordWidthOf(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  });
}

test("draws a sheet bar's word action as a capsule as wide as its word on an iPhone", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "the iPhone's sheet");
  await page.goto("/");
  await expect(
    page.getByText(LIBRARY[0]?.title ?? "", { exact: true }),
  ).toBeVisible();
  await openSortAndFilter(page);
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await settle(sheet);

  const reset = sheet.getByRole("button", { name: "Reset" });
  const capsule = await boxOf(reset);

  expect(capsule.width).toBeCloseTo(
    (await wordWidthOf(reset)) + 2 * WORD_INSET,
    0,
  );
});
