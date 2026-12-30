import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  NOT_STARTED,
  readerBackend,
  readerBook,
  servePages,
  withBookmarkReceipts,
} from "./reader-book.ts";

/** The colour a tooltip takes inside the reader's own dark controls. */
async function tooltipInDarkControls(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.dataset.theme = "dark";
    probe.className = "bg-tooltip";
    document.body.append(probe);
    const { backgroundColor } = getComputedStyle(probe);
    probe.remove();
    return backgroundColor;
  });
}

async function openBook(page: Page): Promise<Locator> {
  await servePages(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
  const { width } = page.viewportSize() ?? { width: 0 };
  await page.mouse.move(width / 2, 1);
  await page.mouse.move(width / 2, 2);
  return page.getByRole("button", { name: "Bookmark this page" });
}

for (const platform of ["linux", "macos", "windows"] as const) {
  test.describe(`dark reader controls in a light app on ${platform}`, () => {
    test.use({
      platform,
      viewport: { width: 1280, height: 800 },
      backend: withBookmarkReceipts({
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
      }),
    });

    test("draw a button's tooltip in the controls' theme", async ({ page }) => {
      const bookmark = await openBook(page);

      await bookmark.hover();

      const tooltip = page
        .locator("[data-tooltip-content]")
        .filter({ hasText: "Bookmark" });
      await expect(tooltip).toHaveCSS(
        "background-color",
        await tooltipInDarkControls(page),
      );
    });

    test("draw a notice in the controls' theme", async ({ page }) => {
      const bookmark = await openBook(page);

      await bookmark.click();

      const words = page
        .getByRole("region", { name: /^Notifications/ })
        .getByText("Page 1 bookmarked", { exact: false })
        .first();
      await expect(words).toBeVisible();
      await expect
        .poll(() =>
          words.evaluate((element) => getComputedStyle(element).colorScheme),
        )
        .toBe("dark");
    });
  });
}
