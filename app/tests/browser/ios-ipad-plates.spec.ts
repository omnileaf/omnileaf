import type { Locator } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";

const IPAD: FakeBackend = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

test.describe("covers with a progress bar on an iPad", () => {
  const SERIES = sampleSeries(3).map((one, index) => ({
    ...one,
    bookCount: 4,
    unreadCount: index === 1 ? 2 : 4,
  }));
  test.use({
    backend: {
      ...IPAD,
      librarySeries: () => ({ series: SERIES, next: null }),
      librarySeriesCount: () => SERIES.length,
    },
  });

  test("keep every name of a row on one line", async ({ page }) => {
    await page.goto("/");
    const covers = page.locator("[data-series-id]");
    await expect(covers).toHaveCount(SERIES.length);
    await expect(covers.getByRole("progressbar")).toHaveCount(1);
    const tops = await Promise.all(
      SERIES.map(async ({ title }) => {
        const { y } = await boxOf(
          covers.locator("p").filter({ hasText: title }),
        );
        return y;
      }),
    );

    expect(new Set(tops).size).toBe(1);
  });
});

test.describe("a series' covers on an iPad", () => {
  test.use({ backend: sampleLibraryOn("ios", { content: "designs" }) });

  test("keep the started book's name on its neighbours' line", async ({
    page,
  }) => {
    await page.goto(`/series/${sampleSeriesId(4)}`);
    const [started, unread] = [3, 4].map((volume) =>
      page
        .getByRole("main")
        .getByRole("listitem")
        .getByText(`Volume ${String(volume)}`, { exact: true })
        .filter({ visible: true })
        .first(),
    ) as [Locator, Locator];
    await expect(started).toBeVisible();

    expect((await boxOf(started)).y).toBeCloseTo((await boxOf(unread)).y, 0);
  });
});
