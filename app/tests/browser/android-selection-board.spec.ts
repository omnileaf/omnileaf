import type { Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  lengthOf,
  selectByLongPress,
  test,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);
const BAR_BUTTON = 40;
const BAR_EDGE_TO_BUTTON = 8;
const BUTTON_TO_TITLE = 4;
const TOP_APP_BAR = 64;
const ACTION_ROW = 64;
const DOCKED_CORNER = "28px";
const MARK_FAILED = "Couldn't mark the series as read";

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function topBar(page: Page): Locator {
  return page.locator("[data-page-toolbar]");
}

function actionBar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

async function startSelecting(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem")).toHaveCount(
    LIBRARY.length,
  );
  await selectByLongPress(page, seriesList(page).getByRole("listitem").nth(1));
  await expect(page.getByText("1 selected").first()).toBeVisible();
}

test.describe(
  "selecting series as Flow 2 draws it on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material top bar");
    });

    test("sets a 40px close button 8px in from the edge, the count 4px after it, on a 64px bar under the status bar", async ({
      page,
    }) => {
      await startSelecting(page);

      const [bar, close, count, safeTop] = await Promise.all([
        boxOf(topBar(page)),
        boxOf(page.getByRole("button", { name: "Cancel selecting" })),
        boxOf(topBar(page).getByText("1 selected")),
        lengthOf(page, "--spacing-safe-top"),
      ]);

      expect(bar.height).toBeCloseTo(TOP_APP_BAR + safeTop, 0);
      expect([close.width, close.height]).toEqual([BAR_BUTTON, BAR_BUTTON]);
      expect(close.x).toBeCloseTo(BAR_EDGE_TO_BUTTON, 0);
      expect(count.x - (close.x + close.width)).toBeCloseTo(BUTTON_TO_TITLE, 0);
    });

    test("ends the bar with Select all and Invert the selection as 40px icons, the last 8px from the edge", async ({
      page,
    }) => {
      await startSelecting(page);
      const selectAll = topBar(page).getByRole("button", {
        name: "Select all",
      });
      const invert = topBar(page).getByRole("button", {
        name: "Invert the selection",
      });

      const [all, inverted] = await Promise.all([
        boxOf(selectAll),
        boxOf(invert),
      ]);

      await expect(selectAll).toHaveText("");
      await expect(invert).toHaveText("");
      expect([all.width, all.height]).toEqual([BAR_BUTTON, BAR_BUTTON]);
      expect([inverted.width, inverted.height]).toEqual([
        BAR_BUTTON,
        BAR_BUTTON,
      ]);
      expect(inverted.x).toBeGreaterThan(all.x);
      expect(
        viewportOf(page).width - (inverted.x + inverted.width),
      ).toBeCloseTo(BAR_EDGE_TO_BUTTON, 0);
    });

    test("inverts the selection among the series shown", async ({ page }) => {
      await startSelecting(page);
      const boxes = seriesList(page).getByRole("checkbox");

      await topBar(page)
        .getByRole("button", { name: "Invert the selection" })
        .click();

      await expect(page.getByText("5 selected").first()).toBeVisible();
      await expect(boxes.nth(1)).not.toBeChecked();
      await expect(boxes.nth(0)).toBeChecked();
    });

    test("rounds the docked action bar's top corners and centres its buttons in a 64px row", async ({
      page,
    }) => {
      await startSelecting(page);
      const bar = actionBar(page);

      const [barBox, button] = await Promise.all([
        boxOf(bar),
        boxOf(bar.getByRole("button", { name: "Tags" })),
      ]);

      await expect(bar).toHaveCSS("border-top-left-radius", DOCKED_CORNER);
      await expect(bar).toHaveCSS("border-top-right-radius", DOCKED_CORNER);
      expect(button.y + button.height / 2).toBeCloseTo(
        barBox.y + ACTION_ROW / 2,
        0,
      );
    });

    test.describe("when marking the series fails", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: () => ({ series: LIBRARY, next: null }),
          librarySeriesCount: () => LIBRARY.length,
          markSeriesRead: () => {
            throw new CommandFailure({
              code: "internal",
              message: "something went wrong inside the app",
            });
          },
        },
      });

      test("says so in a notice clear of the docked action bar", async ({
        page,
      }) => {
        await startSelecting(page);

        await actionBar(page)
          .getByRole("button", { name: "Mark as read" })
          .click();

        const failure = page
          .getByRole("region", { name: /^Notifications/u })
          .getByText(MARK_FAILED);
        await expect(failure).toBeVisible();
        await expect(async () => {
          const line = await boxOf(failure);
          const bar = await boxOf(actionBar(page));
          expect(line.y + line.height).toBeLessThanOrEqual(bar.y);
        }).toPass({ timeout: 5_000 });
      });
    });
  },
);
