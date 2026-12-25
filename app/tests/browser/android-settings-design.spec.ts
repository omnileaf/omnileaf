import { designsOnAndroid } from "./android-design-screens.ts";
import { boxOf, expect, test } from "./fixtures.ts";

const ROWS_TO_LICENCE = 8;

test.describe("settings as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("about", () => {
    test.use({ backend: designsOnAndroid() });

    test("sets the licence line close under the rows", async ({ page }) => {
      await page.goto("/settings/about");
      const licence = page.getByText(/^Omnileaf is free software\./);
      const lastRow = page
        .getByRole("list")
        .filter({ hasText: "Licences" })
        .getByRole("listitem")
        .last();

      const rowEnd = await boxOf(lastRow);
      const line = await licence.evaluate((paragraph) => {
        const words = document.createRange();
        words.selectNodeContents(paragraph);
        return words.getBoundingClientRect().top;
      });
      expect(line - (rowEnd.y + rowEnd.height)).toBeCloseTo(ROWS_TO_LICENCE, 0);
    });
  });

  for (const { place, where, updates } of [
    { place: "the sheet", where: "/", updates: "updated" },
    {
      place: "the page",
      where: "/settings/about/whats-new",
      updates: "updated",
    },
  ]) {
    test.describe(`what’s new in ${place}`, () => {
      test.use({
        backend: designsOnAndroid({ content: "designs-128-series", updates }),
      });
    });
  }

  test.describe("colours", () => {
    test.use({ backend: designsOnAndroid({ wallpaper: "swatch" }) });
  });

  test.describe("rows", () => {
    test.use({ backend: designsOnAndroid() });

    for (const { where, row } of [
      {
        where: "/settings/library/adult-content",
        row: "Use age ratings from book details",
      },
      { where: "/settings/privacy/app-lock", row: "Lock Omnileaf" },
    ]) {
    }
  });
});
