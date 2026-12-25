import { expect, test } from "./fixtures.ts";
import {
  continueReading,
  designsOnAndroid,
  LONG_STRIP,
  MANGA,
} from "./android-design-screens.ts";

test.describe("the reader as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("a paged book", () => {
    test.use({
      backend: designsOnAndroid({ content: "designs-volume-5-started" }),
    });

    test("names the bar below the page Reader controls", async ({ page }) => {
      await continueReading(page, MANGA);

      const bar = page.getByRole("group", { name: "Reader controls" });
      await expect(bar.getByRole("slider")).toBeVisible();
      await expect(
        bar.getByRole("link", { name: /^Next chapter/ }),
      ).toBeVisible();
    });
  });

  test.describe("the guide", () => {
    test.use({ backend: designsOnAndroid(), hasSeenReaderGuide: false });
  });

  test.describe("a long strip", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-strip" }) });

    test("calls the bars toolbars for chapters and for auto scroll", async ({
      page,
    }) => {
      await continueReading(page, LONG_STRIP);
      await page.getByRole("button", { name: "Show the controls" }).click();

      const done = page.getByRole("button", { name: "Got it" });
      await done.click();
      await expect(
        page.getByRole("heading", { name: "Tap to scroll" }),
      ).toBeVisible();
      await done.click();
      const chapters = page.getByRole("toolbar", { name: "Chapters" });
      const start = chapters.getByRole("button", { name: "Start auto scroll" });
      await expect(start).toBeVisible();
      await start.click();

      await expect(
        page
          .getByRole("toolbar", { name: "Auto scroll" })
          .getByRole("button", { name: "Stop auto scroll" }),
      ).toBeVisible();
    });
  });
});
