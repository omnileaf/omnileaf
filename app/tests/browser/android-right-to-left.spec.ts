import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

/** No language the app ships reads right to left yet, so the browser is told that this one does. */
async function readRightToLeft(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const direction = { direction: "rtl" };
    Object.defineProperties(Intl.Locale.prototype, {
      getTextInfo: { configurable: true, value: () => direction },
      textInfo: { configurable: true, get: () => direction },
    });
  });
}

test.describe("right to left on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's phone look");
  });

  test.describe("in the sample library", () => {
    test.use({ backend: sampleLibraryOn("android") });

    test("reads the Library's More menu right to left", async ({ page }) => {
      await readRightToLeft(page);
      await page.goto("/");
      await page
        .getByRole("button", { name: "More for the library", exact: true })
        .click();

      await expect(page.getByRole("menu")).toHaveCSS("direction", "rtl");
    });
  });
});
