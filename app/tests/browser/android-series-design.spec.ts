import {
  continueReading,
  designsOnAndroid,
  MANGA,
  openSeriesPage,
} from "./android-design-screens.ts";
import { boxOf, expect, settle, test } from "./fixtures.ts";
import { serveSampleArt } from "./screens.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";

const LONG_TITLE = sampleSeriesId(19);
const HIGHLIGHT_REACH = 4;
const FIELD_ROOM = 16;
const LINE_BELOW_CHIP = 6;
const GAP_TO_WORDS = 4;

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
      await settle(page.getByRole("main"));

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

  test.describe("volumes that are not in the folder", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-volume-gaps" }) });

    test("keep their words 4 px below their frame", async ({ page }) => {
      await openSeriesPage(page, MANGA);
      const gap = page.getByRole("img", {
        name: "Volumes 5 and 6 are not in the folder",
      });
      const [box, words] = await Promise.all([
        boxOf(gap.locator("> span").first()),
        boxOf(gap.locator("> span").last()),
      ]);

      expect(words.y - (box.y + box.height)).toBeCloseTo(GAP_TO_WORDS, 1);
    });
  });

  test.describe("while it loads", () => {
    const designs = designsOnAndroid();
    let released: Promise<void> = Promise.resolve();
    test.use({
      backend: {
        ...designs,
        seriesOverview: async (id) => {
          await released;
          return designs.seriesOverview(id);
        },
      },
    });

    test("draws the band of the cover that was tapped, which stays as it is", async ({
      page,
    }) => {
      let release: () => void = () => undefined;
      released = new Promise((resolve) => {
        release = resolve;
      });
      await serveSampleArt(page);
      await page.goto("/");
      await page
        .getByRole("list", { name: "Series" })
        .getByRole("link", { name: /^Sample Series 04/ })
        .click();
      await expect(
        page.getByRole("status", { name: "Loading the series" }),
      ).toBeVisible();
      const band = page.locator("[data-series-band]");
      const picture = band.locator("img");
      await expect(picture).toBeVisible();
      const before = await picture.evaluate((image: HTMLImageElement) => {
        image.dataset.seen = "before";
        return image.src;
      });
      await expect.poll(async () => (await boxOf(band)).x).toBe(0);
      const place = await boxOf(band);

      release();

      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(picture).toHaveAttribute("data-seen", "before");
      await expect(picture).toHaveAttribute("src", before);
      expect(await boxOf(band)).toEqual(place);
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
