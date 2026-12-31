import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeRemoval } from "./series-removal.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const LIBRARY = sampleSeries(6);

const removal = new FakeRemoval();
let shelf = new FakeShelf([]);
let deleted = Promise.withResolvers<undefined>();

test.beforeEach(() => {
  removal.reset();
  deleted = Promise.withResolvers<undefined>();
  shelf = new FakeShelf(
    Array.from({ length: 5 }, () => ({ state: "notStarted" }) as const),
  );
});

test.use({
  viewport: { width: 1280, height: 800 },
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    ...removal.backend(),
    removeFromLibrary: async (targets, deleteFiles) => {
      const report = removal.backend().removeFromLibrary(targets, deleteFiles);
      await deleted.promise;
      return report;
    },
  },
});

function question(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Remove from your library?" });
}

async function confirmThenLeave(page: Page): Promise<void> {
  await question(page).getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => removal.asked.length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
}

async function letItFinish(page: Page): Promise<void> {
  deleted.resolve(undefined);
  await expect(page.getByText(/removed from your library/)).toBeVisible();
}

function targetsAsked(): unknown[] {
  return removal.asked.map(({ targets }) => targets.map(({ id }) => id));
}

test.describe("a book deleted from its row", () => {
  test.use({ platform: "linux" });

  function rowOf(page: Page, index: number): Locator {
    return page.getByRole("row").filter({ hasText: shelf.titleOf(index) });
  }

  function boxOfRow(page: Page, index: number): Locator {
    return page.getByRole("checkbox", {
      name: `Select ${shelf.titleOf(index)}`,
    });
  }

  async function askToDelete(page: Page, index: number): Promise<void> {
    await rowOf(page, index)
      .getByRole("cell")
      .nth(2)
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(question(page)).toBeVisible();
  }

  test("leaves a newer question open once it is gone", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await askToDelete(page, 0);
    await confirmThenLeave(page);
    await askToDelete(page, 3);

    await letItFinish(page);
    await question(page).getByRole("button", { name: "Remove" }).click();

    await expect(question(page)).toHaveCount(0);
    expect(targetsAsked()).toEqual([[shelf.idOf(0)], [shelf.idOf(3)]]);
  });

  test("leaves the books picked meanwhile picked", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await askToDelete(page, 0);
    await confirmThenLeave(page);
    await boxOfRow(page, 2).click();

    await letItFinish(page);

    await expect(boxOfRow(page, 2)).toBeChecked();
  });

  test("leaves the other books picked", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await boxOfRow(page, 1).click();
    await boxOfRow(page, 2).click();
    await askToDelete(page, 4);
    await question(page).getByRole("button", { name: "Remove" }).click();

    await letItFinish(page);

    await expect(question(page)).toHaveCount(0);
    expect(targetsAsked()).toEqual([[shelf.idOf(4)]]);
    await expect(boxOfRow(page, 1)).toBeChecked();
    await expect(boxOfRow(page, 2)).toBeChecked();
    await expect(boxOfRow(page, 3)).not.toBeChecked();
  });
});

test.describe("a series removed from its cover", () => {
  test.use({ platform: "windows" });

  async function askToRemove(page: Page, index: number): Promise<void> {
    await page
      .locator("[data-pickable-link]")
      .nth(index)
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from library" }).click();
    await expect(question(page)).toBeVisible();
  }

  test("leaves a newer question open once it is gone", async ({ page }) => {
    await page.goto("/");
    await askToRemove(page, 0);
    await confirmThenLeave(page);
    await askToRemove(page, 3);

    await letItFinish(page);
    await question(page).getByRole("button", { name: "Remove" }).click();

    await expect(question(page)).toHaveCount(0);
    expect(targetsAsked()).toEqual([[LIBRARY[0]?.id], [LIBRARY[3]?.id]]);
  });
});
