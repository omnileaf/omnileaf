import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(4);

testOnlyInItsWebview("linux");
test.use({
  platform: "linux",
  viewport: { width: 1280, height: 800 },
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

function selectionPill(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

async function pickFirstSeries(page: Page): Promise<void> {
  await page.goto("/");
  const covers = page.getByRole("list", { name: "Series" });
  await expect(covers.getByRole("listitem")).toHaveCount(LIBRARY.length);
  await covers
    .getByRole("link")
    .nth(0)
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(selectionPill(page)).toBeVisible();
}

test.describe("the Escape key cap in the library's selection pill", () => {
  test.describe("with only touch", () => {
    test.use({ hasTouch: true });

    test("shows no key cap on Cancel", async ({ page }) => {
      await pickFirstSeries(page);

      await expect(selectionPill(page).locator("kbd:visible")).toHaveCount(0);
      await expect(
        selectionPill(page).getByRole("button", {
          name: "Cancel",
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test.describe("with a mouse or trackpad", () => {
    test.use({ hasTouch: false });

    test("shows the Esc key cap on Cancel", async ({ page }) => {
      await pickFirstSeries(page);

      await expect(selectionPill(page).locator("kbd:visible")).toHaveText(
        "Esc",
      );
    });
  });
});
