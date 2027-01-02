import type { Locator, Page } from "@playwright/test";

import { hideKeyboard, showKeyboard } from "./android-keyboard.ts";
import { boxOf, expect, test, viewportOf } from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const shelf = new FakeShelf([
  { state: "read" },
  { state: "notStarted" },
  { state: "notStarted" },
  { state: "notStarted" },
]);

const PINNED_BAR_HEIGHT = 56;

test.use({ backend: shelf.backend() });

function navigationBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

async function findABook(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await page.getByRole("button", { name: "Find a book" }).click();
  await expect(
    page.getByRole("searchbox", { name: "Find a book" }),
  ).toBeFocused();
}

test.describe(
  "the navigation bar and the keyboard on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android reports the keyboard shown");
    });

    test("hides while the keyboard is up, so the page keeps the room above it", async ({
      page,
    }) => {
      await findABook(page);

      await showKeyboard(page);

      await expect(navigationBar(page)).toBeHidden();
      const main = await boxOf(page.getByRole("main"));
      expect(main.y + main.height).toBeCloseTo(viewportOf(page).height, 0);
    });

    test("keeps Find a book and its first result above the keyboard", async ({
      page,
    }) => {
      await findABook(page);

      await showKeyboard(page);

      const field = page.getByRole("searchbox", { name: "Find a book" });
      const firstResult = page
        .getByRole("list", { name: "Books" })
        .getByRole("listitem")
        .first();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect(firstResult).toBeInViewport();
    });

    test("leaves the page where it was when Find a book opens with no keyboard", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      const main = page.getByRole("main");
      const before = await main.evaluate((scroller) => scroller.scrollTop);

      await page.getByRole("button", { name: "Find a book" }).click();
      await expect(
        page.getByRole("searchbox", { name: "Find a book" }),
      ).toBeFocused();

      expect(await main.evaluate((scroller) => scroller.scrollTop)).toBe(
        before,
      );
    });

    test("comes back once the keyboard closes", async ({ page }) => {
      await findABook(page);
      await showKeyboard(page);
      await expect(navigationBar(page)).toBeHidden();

      await hideKeyboard(page);

      await expect(navigationBar(page)).toBeVisible();
    });
  },
);

async function roomAboveFindABook(page: Page): Promise<number> {
  await page.goto(`/series/${SERIES_ID}`);
  await page.getByRole("button", { name: "Find a book" }).click();
  return page
    .locator("[data-slot=input-group]", {
      has: page.getByRole("searchbox", { name: "Find a book" }),
    })
    .evaluate((field) =>
      Number.parseFloat(getComputedStyle(field).scrollMarginBlockStart),
    );
}

test.describe("Find a book on an iPhone", () => {
  test.use({ platform: "ios", viewport: { width: 390, height: 844 } });

  test("keeps no room for a pinned bar above the field", async ({ page }) => {
    expect(await roomAboveFindABook(page)).toBe(0);
  });
});

for (const viewport of [
  { width: 360, height: 800 },
  { width: 800, height: 360 },
  { width: 820, height: 1180 },
]) {
  test.describe(`Find a book on Android at ${String(viewport.width)} pixels`, () => {
    test.use({ platform: "android", viewport });

    test("keeps room for the pinned bar above the field", async ({ page }) => {
      expect(await roomAboveFindABook(page)).toBeGreaterThan(PINNED_BAR_HEIGHT);
    });
  });
}
