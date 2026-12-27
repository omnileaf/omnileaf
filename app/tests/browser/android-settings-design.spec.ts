import { designsOnAndroid } from "./android-design-screens.ts";
import { boxOf, expect, test } from "./fixtures.ts";

const ROWS_TO_LICENCE = 8;
const DOT_INSET = 4;
const WORDS_INSET = 20;
const PAGE_EDGE = 16;
const PERMISSION_ROW = 72;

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
        const { paddingBlockStart } = getComputedStyle(paragraph);
        return (
          paragraph.getBoundingClientRect().top +
          Number.parseFloat(paddingBlockStart)
        );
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

      test("sets the dots of the changes the way the designs do", async ({
        page,
      }) => {
        await page.goto(where);
        const change = page
          .getByRole("listitem")
          .filter({ hasText: "Back closes an open sheet on Android" })
          .last();
        await expect(change).toBeVisible();

        const dot = await change.evaluate((item) => {
          const before = getComputedStyle(item, "::before");
          const own = getComputedStyle(item);
          const words = document.createRange();
          words.selectNodeContents(item);
          return {
            marker: own.listStyleType,
            content: before.content.split(" / ")[0],
            colour: before.color,
            inset: Number.parseFloat(before.insetInlineStart),
            start: item.getBoundingClientRect().left,
            words: words.getBoundingClientRect().left,
          };
        });
        expect(dot).toMatchObject({
          marker: "none",
          content: '"•"',
          inset: DOT_INSET,
          start: PAGE_EDGE,
          words: PAGE_EDGE + WORDS_INSET,
        });
      });
    });
  }

  test.describe("colours", () => {
    test.use({ backend: designsOnAndroid({ wallpaper: "swatch" }) });

    test("shows the page’s own shades in the wallpaper’s swatch", async ({
      page,
    }) => {
      await page.goto("/settings/appearance");
      const swatch = page.locator('[data-colours-swatch="wallpaper"]');

      await expect(swatch).toHaveCSS(
        "background-image",
        "conic-gradient(rgb(65, 97, 137) 0deg, rgb(65, 97, 137) 50%, rgb(242, 243, 250) 0deg, rgb(242, 243, 250) 75%, rgb(249, 249, 254) 0deg)",
      );
    });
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
      test(`lists the switch on ${where}`, async ({ page }) => {
        await page.goto(where);

        await expect(
          page
            .getByRole("main")
            .getByRole("listitem")
            .getByRole("switch", { name: row }),
        ).toBeVisible();
      });
    }

    for (const { name, icon } of [
      { name: "Folders", icon: "folder" },
      { name: "Notifications", icon: "bell" },
    ]) {
      test(`centres the icon and the words of ${name} in its row`, async ({
        page,
      }) => {
        await page.goto("/settings/privacy/permissions");
        const row = page
          .getByRole("list", { name: "Permissions" })
          .getByRole("listitem")
          .filter({ hasText: name });

        const whole = await boxOf(row);
        for (const part of [
          row.locator(`[data-icon="${icon}"]`),
          row.locator("> span:not([data-icon])").first(),
        ]) {
          const { y, height } = await boxOf(part);
          expect(y + height / 2).toBeCloseTo(whole.y + whole.height / 2, 0);
        }
      });
    }

    test("gives a permission with one line of help the two-line row", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");

      const { height } = await boxOf(
        page
          .getByRole("list", { name: "Permissions" })
          .getByRole("listitem")
          .filter({ hasText: "Folders" }),
      );

      expect(height).toBe(PERMISSION_ROW);
    });

    test("rings the free space’s swatch in the outline’s colour", async ({
      page,
    }) => {
      await page.goto("/settings/storage");
      const swatch = page
        .getByRole("listitem")
        .filter({ hasText: / free$/ })
        .locator('[aria-hidden="true"]');

      await expect(swatch).toHaveCSS(
        "border-block-start-color",
        "rgb(115, 125, 117)",
      );
    });

    test("lists what can be cleared from storage", async ({ page }) => {
      await page.goto("/settings/storage");

      await expect(
        page
          .getByRole("main")
          .getByRole("listitem")
          .getByRole("button", { name: /^Clear/ }),
      ).toHaveCount(2);
    });
  });
});
