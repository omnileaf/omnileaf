import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

test.describe(
  "Open-source licences on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("heads each licence in the accent at 14px", async ({ page }) => {
      await page.goto("/settings/about/licences");
      const heading = page.getByRole("heading", { level: 2 }).first();

      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(heading).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
    });

    test("lists the packages in regular weight, with no chevrons", async ({
      page,
    }) => {
      await page.goto("/settings/about/licences");
      const row = page
        .locator('main a[href^="/settings/about/licences/"]')
        .first();

      await expect(row.locator("bdi")).toHaveCSS("font-weight", "400");
      await expect(row.locator("svg:visible, [data-icon]:visible")).toHaveCount(
        0,
      );
    });

    test("spaces a package's name like every row's title", async ({ page }) => {
      await page.goto("/settings/about/licences");
      const name = page
        .locator('main a[href^="/settings/about/licences/"] bdi')
        .first();

      await expect(name).toHaveCSS("letter-spacing", "0.5px");
      await expect(name).toHaveCSS("font-size", "16px");
      await expect(name).toHaveCSS("line-height", "24px");
    });

    test("heads the first licence right under the intro and sets each package as a 56px row, 24px short of the end", async ({
      page,
    }) => {
      await page.goto("/settings/about/licences");
      const intro = await boxOf(page.getByText(/^The packages this build/));
      const heading = await boxOf(
        page.getByRole("heading", { level: 2 }).first(),
      );
      const row = page
        .locator('main a[href^="/settings/about/licences/"]')
        .first();

      expect(heading.y - (intro.y + intro.height)).toBeCloseTo(0, 0);
      expect((await boxOf(row)).height).toBeCloseTo(56, 0);
      await expect(row).toHaveCSS("padding-right", "24px");
    });
  },
);
