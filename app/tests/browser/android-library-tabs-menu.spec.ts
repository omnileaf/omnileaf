import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
] as LibraryCategory[];
const MENU_ICON = 20;
const MENU_WIDTH = 200;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryCategories: () => [...CATEGORIES],
    categorySeriesCount: () => 6,
  },
});

test.describe(
  "a Library tab's menu on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material menu");
    });

    test("draws each item's icon as a 20px Material symbol", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");

      await page.getByRole("button", { name: "More for Reading" }).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();

      await expect(menu.locator("svg")).toHaveCount(0);
      const icons = menu.locator("[data-icon]");
      await expect(icons).toHaveCount(await menu.getByRole("menuitem").count());
      for (const icon of await icons.all()) {
        expect((await boxOf(icon)).width).toBe(MENU_ICON);
      }
    });

    for (const tab of ["New chapters", "Manga"]) {
      test(`opens the ${tab} tab's menu 200px wide, as drawn`, async ({
        page,
      }) => {
        await page.goto("/settings/library/tabs");

        await page.getByRole("button", { name: `More for ${tab}` }).click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();

        expect((await boxOf(menu)).width).toBe(MENU_WIDTH);
      });
    }
  },
);

test.describe(
  "a Library tab's menu on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: { width: 820, height: 1180 } });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("keeps each item's icon as it was before the phone's Material symbols", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");

      await page.getByRole("button", { name: "More for Reading" }).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();

      await expect(menu.locator("[data-icon]")).toHaveCount(0);
      await expect(menu.locator("svg")).toHaveCount(
        await menu.getByRole("menuitem").count(),
      );
    });
  },
);
