import { designsOnAndroid } from "./android-design-screens.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import { serveSampleArt } from "./screens.ts";

test.describe("the library as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("search", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-harbour-search",
        search: "harbour",
      }),
    });

    for (const scale of [1, LARGEST_TEXT_SCALE]) {
      test(`lines a found series’ cover up with its title at ${String(scale)} times the text`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        await serveSampleArt(page);
        await page.goto("/search");
        await page.getByRole("searchbox").fill("harbour");
        const found = page
          .getByRole("list", { name: "Series found" })
          .getByRole("listitem");
        await expect(found).toHaveCount(3);

        for (const row of await found.all()) {
          const cover = await boxOf(row.locator('[data-slot="list-cover"]'));
          const title = await boxOf(row.locator("p").first());
          expect(cover.y).toBeCloseTo(title.y, 1);
        }
      });
    }
  });

  test.describe("search with a folder away", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-not-connected-search",
        missing: "drive",
        search: "harbour",
        shownmissing: "anyway",
      }),
    });

    test("lines up the cover of a series that is not connected too", async ({
      page,
    }) => {
      await serveSampleArt(page);
      await page.goto("/search");
      await page.getByRole("searchbox").fill("harbour");
      const away = page
        .getByRole("list", { name: "Series found" })
        .getByRole("listitem")
        .filter({ hasText: "Not connected" })
        .first();

      const cover = await boxOf(away.locator('[data-slot="list-cover"]'));
      const title = await boxOf(
        away.getByText("The Harbour Letters", { exact: true }),
      );
      expect(cover.y).toBeCloseTo(title.y, 1);
    });
  });

  test.describe("covers", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-128-series" }) });
  });

  test.describe("stacked covers", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-webtoon" }) });
  });
});
