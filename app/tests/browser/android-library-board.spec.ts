import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, test, tokenColour } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

function firstCover(page: Page): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .first()
    .getByRole("link")
    .first();
}

async function pressOf(link: Locator): Promise<string> {
  return link.evaluate(
    (element) => getComputedStyle(element, "::after").backgroundColor,
  );
}

test.describe("An Android phone's library", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android phones' library");
  });

  test.describe("with series", () => {
    test.use({ backend: sampleLibraryOn("android") });

    test.beforeEach(async ({ page }) => {
      await serveSampleArt(page);
    });

    test("starts the covers 8px under the category tabs", async ({ page }) => {
      await page.goto("/");
      const tabs = await boxOf(
        page.getByRole("tablist", { name: "Categories" }),
      );

      const cover = await boxOf(firstCover(page));

      expect(cover.y - (tabs.y + tabs.height)).toBe(8);
    });

    test("tints a cover tile while it is held", async ({ page }) => {
      await page.goto("/");
      const link = firstCover(page);
      const box = await boxOf(link);
      const atRest = await pressOf(link);

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await expect
        .poll(() => pressOf(link))
        .toBe(await tokenColour(page, "--native-color-row-pressed"));
      await page.mouse.move(0, 0);
      await page.mouse.up();

      expect(atRest).toBe("rgba(0, 0, 0, 0)");
    });
  });
});
