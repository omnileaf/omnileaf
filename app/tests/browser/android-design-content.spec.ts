import { expect, test } from "./fixtures.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const DESIGN_CONTENT = { content: "designs" };
const THIRD_VOLUME = sampleBookId(4, 3);

test.describe(
  "The sample library with the content the designs draw, on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test.use({ backend: sampleLibraryOn("android", DESIGN_CONTENT) });

    test("draws the twelve series of the Library, from Series 01 to Series 12", async ({
      page,
    }) => {
      await page.goto("/");

      const tiles = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem");

      await expect(
        page.locator("main header [data-slot=series-count]"),
      ).toHaveText("12 series");
      await expect(tiles.first()).toContainText("Sample Series 01");
      await expect(tiles.last()).toContainText("Sample Series 12");
    });

    test("opens Series 04 on Volume 3, page 14 of 192", async ({ page }) => {
      await page.goto(`/series/${sampleSeriesId(4)}`);

      await expect(
        page.getByRole("region", { name: "Continue" }),
      ).toContainText("Volume 3, page 14 of 192");
    });

    test("heads History with Series 04 at page 14 of 192", async ({ page }) => {
      await page.goto("/history");

      const first = page.getByRole("listitem").first();

      await expect(first).toContainText("Sample Series 04");
      await expect(first).toContainText("page 14 of 192");
    });

    test("opens the reader on page 14 of 192", async ({ page }) => {
      await page.goto(`/read/${THIRD_VOLUME}`);

      await expect(
        page.getByRole("button", {
          name: "Sample Series 04 Volume 3 · 14 of 192, Jump to a book",
        }),
      ).toBeVisible();
    });
  },
);
