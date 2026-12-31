import type { Locator } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { entry, THURSDAY_EVENING } from "./history-entries.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";

const IPAD: FakeBackend = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };
const LARGE_BUTTON = 50;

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

test.describe("History on an iPad", () => {
  test.use({
    backend: {
      ...IPAD,
      readingHistory: () => ({
        entries: [
          entry(4, "2026-10-08T21:40:00.000Z", {
            state: "page",
            page: 14,
            pageCount: 192,
          }),
          entry(7, "2026-10-08T08:12:00.000Z", { state: "end" }),
        ],
        next: null,
      }),
    },
  });

  test("sets a day's books on a white plate over the grey ground", async ({
    page,
  }) => {
    await page.clock.setFixedTime(THURSDAY_EVENING);
    await page.goto("/history");
    const list = page
      .getByRole("region", { name: "Today" })
      .getByRole("list")
      .first();

    await expect(page.locator('main [data-ground="grouped"]')).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect(list).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-group"),
    );
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

test.describe("History with nothing in it on an iPad", () => {
  test.use({ backend: IPAD });

  test("offers the library as a filled capsule", async ({ page }) => {
    await page.goto("/history");
    const link = page
      .getByRole("main")
      .getByRole("link", { name: "Go to the library" });

    await expect(link).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-primary"),
    );
    expect((await boxOf(link)).height).toBe(LARGE_BUTTON);
  });
});
