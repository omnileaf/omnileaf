import { expect, test } from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const TWENTY_FOUR_HOUR_TIME = /\b\d{2}:\d{2}\b/u;
const TWELVE_HOUR_MARK = /\b[AP]M\b/u;

test.describe(
  "The sample library's states on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test.describe("with a wallpaper swatch", () => {
      test.use({
        backend: sampleLibraryOn("android", { wallpaper: "swatch" }),
      });

      test("draws the Colours section of Appearance", async ({ page }) => {
        await page.goto("/settings/appearance");

        const colours = page.getByRole("radiogroup", { name: "Colours" });

        await expect(
          colours.getByRole("radio", { name: "From your wallpaper" }),
        ).toBeVisible();
      });
    });

    test.describe("without a wallpaper swatch", () => {
      test.use({ backend: sampleLibraryOn("android") });

      test("leaves the Colours section out of Appearance", async ({ page }) => {
        await page.goto("/settings/appearance");

        await expect(
          page.getByRole("heading", { level: 1, name: "Appearance" }),
        ).toBeVisible();
        await expect(
          page.getByRole("radiogroup", { name: "Colours" }),
        ).toHaveCount(0);
      });
    });

    test.describe("with the phone's clock on 24 hours", () => {
      test.use({ backend: sampleLibraryOn("android", { clock: "24h" }) });

      test("draws times such as 21:40 under the System time format", async ({
        page,
      }) => {
        await page.goto("/history");

        const entry = page.getByRole("listitem").first();

        await expect(entry).toContainText(TWENTY_FOUR_HOUR_TIME);
        await expect(entry).not.toContainText(TWELVE_HOUR_MARK);
      });
    });

    test.describe("with the phone's clock following the language", () => {
      test.use({ backend: sampleLibraryOn("android") });

      test("draws 12-hour times in English", async ({ page }) => {
        await page.goto("/history");

        await expect(page.getByRole("listitem").first()).toContainText(
          TWELVE_HOUR_MARK,
        );
      });
    });

    test.describe("with library folders in trouble", () => {
      test.use({ backend: sampleLibraryOn("android", { folders: "trouble" }) });

      test("lists a healthy folder, one that looks empty and one still being counted", async ({
        page,
      }) => {
        await page.goto("/settings/library");

        const row = (name: string) =>
          page.getByRole("listitem").filter({ hasText: name });

        await expect(row("Sample Comics")).toContainText(/\d+ books/u);
        await expect(
          page.getByRole("heading", { name: "Sample Archive looks empty" }),
        ).toBeVisible();
        await expect(row("Sample Archive")).toContainText("Looks empty");
        await expect(row("Sample Weekly")).toContainText("Counting… 38 so far");
      });

      test("says the folder looks empty and counts its series as hidden", async ({
        page,
      }) => {
        await page.goto("/");

        await expect(page.locator("[data-slot=series-count]")).toHaveText(
          "19 series · 2 hidden",
        );
        await expect(
          page.getByText("Sample Archive looks empty"),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Show the folder, Sample Archive" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Find the folder" }),
        ).toBeVisible();
      });
    });

    test.describe("with a search for harbour", () => {
      test.use({ backend: sampleLibraryOn("android", { search: "harbour" }) });

      test("finds three series and two chapter titles", async ({ page }) => {
        await page.goto("/search?q=harbour");

        await expect(
          page.getByRole("heading", { name: "Series and books · 3" }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Chapter titles · 2" }),
        ).toBeVisible();
        await expect(page.getByText("The Harbour Letters")).toBeVisible();
      });
    });

    test.describe("with Series 04's details from its file", () => {
      test.use({ backend: sampleLibraryOn("android", { details: "file" }) });

      test("marks what was edited and says what the file gave", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(4)}/edit`);

        await expect(
          page.getByText("From the file: “Sample Series 04 (2019 edition)”"),
        ).toBeVisible();
        await expect(page.getByText("Author A")).toBeVisible();
        await expect(page.getByText("Author C")).toBeVisible();
        await expect(page.getByText("Slice of life")).toBeVisible();
        await expect(page.getByText("Edited")).toHaveCount(3);
      });
    });
  },
);
