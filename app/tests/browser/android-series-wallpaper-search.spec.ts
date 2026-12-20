import { MUTED_WALLPAPER_BY_CONTRAST } from "../sample-wallpaper.ts";
import { expect, settle, targetOf, test, tokenColour } from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const TRANSPARENT = "rgba(0, 0, 0, 0)";
const TARGET = 48;

test.use({
  backend: {
    ...new SectionShelf(volumes(1, 2)).backend(),
    wallpaperColours: () => MUTED_WALLPAPER_BY_CONTRAST.standard,
  },
});

test.skip(
  ({ platform }) => platform !== "android",
  "Android phone wallpaper colours",
);

for (const colorScheme of ["light", "dark"] as const) {
  test(
    `fills the expanded Series search button on a neutral wallpaper in ${colorScheme}`,
    { tag: "@native" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto("/settings/appearance");
      await page.getByRole("radio", { name: "From your wallpaper" }).click();
      await page.goto(`/series/${SERIES_ID}`);
      await expect(page.locator("html")).toHaveAttribute(
        "data-colours",
        "wallpaper",
      );

      const find = page.getByRole("button", { name: "Find a book" });
      const sort = page.getByRole("button", { name: "Sort and filter" });
      const field = page.getByRole("searchbox", { name: "Find a book" });
      await expect(find).toHaveAttribute("aria-expanded", "false");
      await expect(find).toHaveCSS("background-color", TRANSPARENT);
      expect(await targetOf(find)).toMatchObject({
        width: TARGET,
        height: TARGET,
      });

      await find.tap();

      await expect(field).toBeFocused();
      await expect(find).toHaveAttribute("aria-expanded", "true");
      await settle(find);
      await expect(find).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
      await expect(find).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-primary"),
      );
      await expect(sort).toHaveCSS("background-color", TRANSPARENT);
      expect(await targetOf(find)).toMatchObject({
        width: TARGET,
        height: TARGET,
      });

      await field.press("Escape");

      await expect(find).toBeFocused();
      await expect(find).toHaveAttribute("aria-expanded", "false");
      await expect(find).toHaveCSS("background-color", TRANSPARENT);
    },
  );
}
