import type { Page } from "@playwright/test";

import { designsOnAndroid } from "./android-design-screens.ts";
import { boxOf, expect, test } from "./fixtures.ts";
import { serveSampleArt } from "./screens.ts";

const ART_SCALE = 1.05;

async function openFirstLaunch(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
}

async function goOn(page: Page, times: number): Promise<void> {
  await page.getByRole("button", { name: "Get started" }).click();
  for (let step = 0; step < times; step += 1) {
    await page
      .getByText(`${String(step + 1)} of 3`)
      .first()
      .waitFor();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
}

test.describe("the first launch as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("the welcome", () => {
    test.use({
      backend: designsOnAndroid({ launch: "first", home: "library" }),
    });

    test("fills the round app mark, its art 5% larger than the icon’s", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      const mark = page.locator('[data-slot="app-mark"]');
      const frame = await boxOf(mark);
      const art = await boxOf(mark.locator("img"));

      await expect(mark).toHaveCSS("overflow", "hidden");
      expect(frame.width).toBe(96);
      expect(art.width).toBeCloseTo(frame.width * ART_SCALE, 1);
      expect(art.x + art.width / 2).toBeCloseTo(frame.x + frame.width / 2, 1);
    });
  });

  test.describe("counting", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-first-launch",
        launch: "first",
        folders: "importing-one",
      }),
    });
  });

  test.describe("the found books", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-first-launch",
        launch: "first",
      }),
    });

    test("draws the kit’s own check in the seal", async ({ page }) => {
      await openFirstLaunch(page);
      await goOn(page, 3);

      const check = page.locator('[data-ready-seal] [data-icon="check"]');
      await expect(check).toBeVisible();
      await expect(check).toHaveCSS("width", "40px");
    });
  });
});
