import type { Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const BUTTON_HEIGHT_PX = 44;
const LISTED = sampleSeries(3);
const EMPTY = "Your library is empty";

function showing(series: ReturnType<typeof sampleSeries>) {
  return {
    platform: "ios",
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: [...series], next: null }),
      librarySeriesCount: () => series.length,
    },
  } as const;
}

function barRoom(page: Page): Promise<number> {
  return page.locator("[data-title-bar]").evaluate((bar) => {
    const { paddingBlockStart, paddingBlockEnd, borderBlockEndWidth } =
      getComputedStyle(bar);
    return (
      bar.getBoundingClientRect().height -
      Number.parseFloat(paddingBlockStart) -
      Number.parseFloat(paddingBlockEnd) -
      Number.parseFloat(borderBlockEndWidth)
    );
  });
}

test.describe("the Library's title on an iPhone", () => {
  test.beforeEach(({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "iPads have their tabs above the title",
    );
  });

  for (const { shelf, series, landmark } of [
    { shelf: "with series", series: LISTED, landmark: LISTED[0]?.title ?? "" },
    { shelf: "without series", series: [], landmark: EMPTY },
  ]) {
    test.describe(shelf, () => {
      test.use(showing(series));

      test(`sits under a bar as tall as its buttons ${shelf} @native`, async ({
        page,
      }) => {
        await page.goto("/");
        await expect(page.getByText(landmark).first()).toBeVisible();

        expect(await barRoom(page)).toBeCloseTo(BUTTON_HEIGHT_PX, 0);
        const bar = await boxOf(page.locator("[data-title-bar]"));
        const title = await boxOf(page.getByRole("heading", { level: 1 }));
        expect(title.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      });
    });
  }
});
