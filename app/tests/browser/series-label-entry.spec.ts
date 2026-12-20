import { expect, test } from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

test.describe("entering the series label editor", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...new FakeShelf([{ state: "notStarted" }]).backend(),
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
    },
  });

  test("focuses Add a tag from Tags and New category from More", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios" && platform !== "android", "Phone actions");
    await page.goto(`/series/${SERIES_ID}`);
    const dialog = page.getByRole("dialog", { name: "Categories and tags" });
    await page.getByRole("button", { name: `Tags for ${SERIES_TITLE}` }).tap();
    await expect(
      dialog.getByRole("textbox", { name: "Add a tag" }),
    ).toBeFocused();
    await page.keyboard.type("Sample tag");
    await expect(
      dialog.getByRole("textbox", { name: "Add a tag" }),
    ).toHaveValue("Sample tag");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page
      .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
      .tap();
    await page.getByRole("menuitem", { name: "Categories and tags…" }).tap();
    await expect(
      dialog.getByRole("textbox", { name: "New category" }),
    ).toBeFocused();
  });

  test("opens the iPhone label sheet with its Close and Done bar", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "The iPhone label sheet");
    await page.goto(`/series/${SERIES_ID}`);
    await page.getByRole("button", { name: `Tags for ${SERIES_TITLE}` }).tap();
    const dialog = page.getByRole("dialog", { name: "Categories and tags" });
    const done = dialog.getByRole("button", { name: "Done", exact: true });
    await expect(done).toHaveCSS("color", "rgb(255, 255, 255)");
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(dialog).toBeHidden();
  });
});
