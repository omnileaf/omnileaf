import type { Page } from "@playwright/test";

import {
  boxOf,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const BOOKS = [
  { state: "read" },
  { state: "started", page: 14 },
  { state: "notStarted" },
] as const;
const SUMMARY =
  "A harbour town keeps its lighthouse lit through a winter of storms, while the keeper's daughter learns the old signals, maps the reefs her father never charted and finds a ship that should not be there.";

test.use({
  backend: {
    ...new FakeShelf(
      BOOKS,
      { summary: SUMMARY, tags: ["Adventure", "Sea"] },
      192,
    ).backend(),
    appInfo: () => fakeAppInfo("ios"),
  },
});

test.beforeEach(({ page }) => {
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "the iPhone's series page",
  );
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("puts Continue right under the series' circles, before its summary", async ({
  page,
}) => {
  await openSeries(page);

  const circles = await boxOf(page.getByRole("button", { name: /^Mark/ }));
  const card = await boxOf(
    page.locator("[data-slot=card]").filter({
      has: page.getByRole("link", { name: /^Continue/ }),
    }),
  );
  const summary = await boxOf(page.getByText(SUMMARY));

  expect(card.y).toBeGreaterThan(circles.y + circles.height);
  expect(card.y + card.height).toBeLessThan(summary.y);
});
