import {
  continueReading,
  designsOnAndroid,
  MANGA,
  openSeriesPage,
} from "./android-design-screens.ts";
import { boxOf, expect, test } from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";

const LONG_TITLE = sampleSeriesId(19);
const HIGHLIGHT_REACH = 4;
const FIELD_ROOM = 16;
const LINE_BELOW_CHIP = 6;

test.describe("a series page as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("its books", () => {
    test.use({ backend: designsOnAndroid() });

    test("reaches 4 px past the book just read, whose words keep the cover’s width", async ({
      page,
    }) => {
      await continueReading(page, MANGA);
      await expect(
        page.getByRole("button", { name: "Hide the controls" }),
      ).toBeVisible();
      await page.keyboard.press("End");
      await expect(page.getByRole("img", { name: "Page 192" })).toBeVisible();
      await page.keyboard.press("ArrowRight");
      await page.getByRole("link", { name: "Back to the series" }).click();
      const line = page.getByText("Read just now · 192 pages", {
        exact: true,
      });
      await expect(line).toBeVisible();

      const tile = page
        .getByRole("list", { name: "Volumes", exact: true })
        .getByRole("listitem")
        .filter({ has: line });
      const cell = await boxOf(tile);
      expect(await boxOf(tile.getByRole("link"))).toEqual({
        x: cell.x - HIGHLIGHT_REACH,
        y: cell.y - HIGHLIGHT_REACH,
        width: cell.width + 2 * HIGHLIGHT_REACH,
        height: cell.height + 2 * HIGHLIGHT_REACH,
      });
      expect((await boxOf(line)).width).toBeCloseTo(cell.width, 1);
    });

    test("says that a book is bookmarked", async ({ page }) => {
      await openSeriesPage(page, MANGA);

      await expect(
        page
          .getByRole("list", { name: "Volumes", exact: true })
          .getByRole("link", { name: /^Volume 2.*Bookmarked.*Read/ }),
      ).toBeVisible();
    });

    test("spaces the words typed in its search like other text", async ({
      page,
    }) => {
      await openSeriesPage(page, MANGA);
      await page.getByRole("button", { name: "Find a book" }).click();

      await expect(page.getByRole("searchbox")).toHaveCSS(
        "letter-spacing",
        "0.5px",
      );
    });
  });

  test.describe("its writers", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-long-title" }) });

    test("underlines a writer 2 px below the name", async ({ page }) => {
      await openSeriesPage(page, LONG_TITLE);
      await page.getByRole("button", { name: "Details", exact: true }).click();

      await expect(
        page.getByRole("link", { name: "Author A" }).last(),
      ).toHaveCSS("text-underline-offset", "2px");
    });
  });

  test.describe("its title being edited", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-edit-details",
        details: "file",
      }),
    });

    test("leaves 16 px above and below the lines of a long title", async ({
      page,
    }) => {
      await openSeriesPage(page, MANGA);
      await page
        .locator("header")
        .getByRole("button", { name: /^More for/ })
        .click();
      await page.getByRole("menuitem", { name: "Edit details" }).click();
      const title = page.getByRole("textbox", { name: "Title" });

      await expect
        .poll(() =>
          title.evaluate((field) => {
            const frame = field.closest('[data-slot="outlined-field"]');
            const lines = getComputedStyle(field);
            return (
              (frame ?? field).getBoundingClientRect().height -
              (field.clientHeight -
                Number.parseFloat(lines.paddingBlockStart) -
                Number.parseFloat(lines.paddingBlockEnd))
            );
          }),
        )
        .toBe(2 * FIELD_ROOM);
    });
  });

  test.describe("a series with books that are not connected", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-split-series",
        missing: "drive",
        volume6: "present",
      }),
    });

    test("leaves 24 px between the words of its last books and the next heading", async ({
      page,
    }) => {
      await openSeriesPage(page, MANGA);
      const lastWords = page
        .getByRole("list", { name: "Volumes" })
        .getByText("Not connected")
        .last();
      const heading = page.getByRole("heading", {
        name: "Also in your library",
      });
      await heading.scrollIntoViewIfNeeded();

      await expect
        .poll(async () => {
          const words = await boxOf(lastWords);
          return (await boxOf(heading)).y - (words.y + words.height);
        })
        .toBeCloseTo(24, 0);
    });
  });

  test.describe("a series that is not connected", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-not-connected",
        missing: "folder",
      }),
    });

    test("announces that the series is not connected", async ({ page }) => {
      await openSeriesPage(page, MANGA);

      await expect(
        page.getByRole("status").filter({
          has: page.getByRole("button", { name: "Find the folder" }),
        }),
      ).toBeVisible();
    });

    test("lines the chip up with the words above it, 6 px over the folder", async ({
      page,
    }) => {
      await openSeriesPage(page, MANGA);
      const books = page.locator("h1 ~ p", {
        has: page.locator('[data-slot="not-connected-tag"]'),
      });
      const count = await boxOf(books);
      const shown = await boxOf(
        books.locator('[data-slot="not-connected-tag"]'),
      );
      const folder = await boxOf(
        page.getByRole("img", { name: "Folder", exact: true }),
      );

      expect(shown.x).toBeCloseTo(count.x, 1);
      expect(folder.y - (shown.y + shown.height)).toBeCloseTo(
        LINE_BELOW_CHIP,
        1,
      );
    });
  });
});
