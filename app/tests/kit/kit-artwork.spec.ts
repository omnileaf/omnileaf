import { expect, test } from "@playwright/test";

import { glyphsWithoutArtwork } from "../browser/glyph-artwork.ts";
import { openKitPage } from "./kit-page.ts";

test("draws every glyph on the kit page in its artwork once the artwork is in place", async ({
  page,
}) => {
  test.skip(test.info().project.name !== "android", "Android's artwork");
  await openKitPage(page, "light");

  await expect(page.locator(":root")).toHaveAttribute(
    "data-android-artwork",
    "attached",
  );
  expect(await glyphsWithoutArtwork(page)).toEqual([]);
});
