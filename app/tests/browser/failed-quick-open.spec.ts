import type { Locator, Page } from "@playwright/test";

import {
  ErrorReports,
  expectTheFailureSaidIn,
  refused,
} from "./failed-actions.ts";
import { commandsAsked } from "./fake-backend.ts";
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

async function openQuickOpen(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(
    page.getByRole("main").getByRole("listitem").first(),
  ).toBeVisible();
  await page.keyboard.press("Control+k");
  const quickOpen = page.getByRole("dialog", { name: "Quick open" });
  await expect(quickOpen).toBeVisible();
  return quickOpen;
}

function searchBox(quickOpen: Locator): Locator {
  return quickOpen.getByRole("combobox", { name: "Search or go to a page" });
}

test("says the search failed inside Quick open, and no error dialog", async ({
  page,
}) => {
  const quickOpen = await openQuickOpen(page);

  await searchBox(quickOpen).fill("sample");

  await expectTheFailureSaidIn(
    page,
    quickOpen,
    "Couldn’t search your library. Try again.",
    reports,
  );
});

test("leaves out the words for no match while the search keeps failing, and says it once", async ({
  page,
}) => {
  const quickOpen = await openQuickOpen(page);

  await searchBox(quickOpen).fill("z");
  const line = quickOpen.getByRole("alert");
  await expect(line).toBeVisible();
  const first = await line.elementHandle();
  await searchBox(quickOpen).pressSequentially("zzzz", { delay: 80 });
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
  expect(await first.evaluate((element) => element.isConnected)).toBe(true);

  await expectTheFailureSaidIn(
    page,
    quickOpen,
    "Couldn’t search your library. Try again.",
    reports,
  );
  await expect(
    page.getByText("Couldn’t search your library. Try again."),
  ).toHaveCount(1);
  await expect(quickOpen.getByText(/^Nothing called/u)).toHaveCount(0);
});
