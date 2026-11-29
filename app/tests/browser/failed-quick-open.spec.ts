import type { Page } from "@playwright/test";

import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  refused,
} from "./failed-actions.ts";
import {
  DEFAULT_BACKEND,
  expect,
  LARGE_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const CATALOG = sampleSeries(6);
const reports = new ErrorReports();

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...CATALOG], next: null }),
    librarySeriesCount: () => CATALOG.length,
    librarySearch: refused,
    offerInterfaceErrorReport: reports.offer,
  },
});

test.beforeEach(({ page }) => {
  reports.clear();
  test.skip(viewportOf(page).width < LARGE_MIN_WIDTH, "desktop only");
});

async function typeInQuickOpen(page: Page, text: string): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("main").getByRole("listitem").first(),
  ).toBeVisible();
  await page.keyboard.press("Control+k");
  const quickOpen = page.getByRole("dialog", { name: "Quick open" });
  await expect(quickOpen).toBeVisible();
  await quickOpen
    .getByRole("combobox", { name: "Search or go to a page" })
    .fill(text);
}

test("says the search failed, in one notice and no error dialog", async ({
  page,
}) => {
  await typeInQuickOpen(page, "sample");

  await expectOnlyTheFailureNotice(
    page,
    "Couldn't search your library. Try again.",
    reports,
  );
});
