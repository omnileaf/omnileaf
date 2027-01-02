import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1280, height: 800 };
const NOT_STARTED = { state: "notStarted" } as const;
const shelf = new FakeShelf(Array.from({ length: 4 }, () => NOT_STARTED));

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
  },
});

function pickedCount(page: Page): Locator {
  return page.locator("[data-picking-bar]").getByText(/selected$/);
}

async function startPickingFrom(page: Page, book: number): Promise<void> {
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(book)}` })
    .click();
  await panelAtRest(page);
  await page
    .getByRole("dialog", { name: shelf.titleOf(book) })
    .getByRole("button", { name: "Select", exact: true })
    .or(page.getByRole("menuitem", { name: "Select", exact: true }))
    .click();
  await expect(pickedCount(page).first()).toHaveText("1 selected");
}

test.describe(
  "picking a series' book rows on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android ends picking at none");
    });

    test("ends picking once the last row is unticked at a wider width, and picks nothing once narrow again", async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(`/series/${SERIES_ID}`);
      await expect(
        page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
      ).toBeVisible();
      await startPickingFrom(page, 0);
      await page.setViewportSize(TABLET);
      const box = page.getByRole("checkbox", {
        name: `Select ${shelf.titleOf(0)}`,
      });
      await expect(box).toBeChecked();

      await box.click();

      await expect(box).toHaveCount(0);
      await expect(pickedCount(page)).toHaveCount(0);
      await page.setViewportSize(PHONE);
      await expect(
        page.getByRole("navigation", { name: "Main" }),
      ).toBeVisible();
      await startPickingFrom(page, 1);
      await expect(
        page.getByRole("checkbox", { name: `Select ${shelf.titleOf(0)}` }),
      ).not.toBeChecked();
    });
  },
);
