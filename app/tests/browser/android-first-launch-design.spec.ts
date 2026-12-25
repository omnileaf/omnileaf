import type { Page } from "@playwright/test";

import { designsOnAndroid } from "./android-design-screens.ts";
import {
  boxOf,
  expect,
  pixelAt,
  pixelOf,
  screenshotPixels,
  test,
  tokenColour,
} from "./fixtures.ts";
import { serveSampleArt } from "./screens.ts";

const ART_SCALE = 1.05;
const COVER = { width: 52, height: 78 };
const THIN_RING = 1.6;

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

    test("breaks the path of the home folder after an arrow", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await goOn(page, 0);
      const path = page.getByText("Internal storage › Documents › Omnileaf");
      await expect(path).toBeVisible();

      const secondLine = await path.evaluate((element) => {
        const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let first: number | undefined;
        while (words.nextNode() !== null) {
          const text = words.currentNode;
          const value = text.nodeValue ?? "";
          for (let at = 0; at < value.length; at += 1) {
            range.setStart(text, at);
            range.setEnd(text, at + 1);
            const { top } = range.getBoundingClientRect();
            if (value[at]?.trim() === "") {
              continue;
            }
            first ??= top;
            if (top > first + 1) {
              return value.slice(at).trim();
            }
          }
        }
        return undefined;
      });
      expect(secondLine).toBe("Omnileaf");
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

    test("says which folder the counting wheel counts, with a ring of 1.6 px", async ({
      page,
    }) => {
      await openFirstLaunch(page);
      await goOn(page, 1);

      const wheel = page.getByRole("progressbar", { name: "Counting Comics" });
      await expect(wheel).toBeVisible();
      await expect(wheel).toHaveCSS("width", "16px");
      await expect(wheel.locator("circle")).toHaveAttribute(
        "stroke-width",
        String(THIN_RING),
      );
    });
  });

  test.describe("the found books", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-first-launch",
        launch: "first",
      }),
    });

    test("stands the found covers on a 2 px line, without a ring", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openFirstLaunch(page);
      await goOn(page, 3);
      const covers = page.locator('[data-slot="list-cover"]');
      await expect(covers).toHaveCount(5);
      const shelf = await boxOf(page.locator('[data-slot="ready-shelf"]'));

      for (const cover of await covers.all()) {
        const { width, height, y } = await boxOf(cover);
        expect(width).toBeCloseTo(COVER.width, 1);
        expect(height).toBeCloseTo(COVER.height, 1);
        expect(y + height).toBeCloseTo(shelf.y + shelf.height, 1);
        await expect(cover).toHaveCSS("border-top-width", "0px");
        await expect(cover).toHaveCSS("border-top-left-radius", "4px");
      }
      expect(shelf.height).toBe(96);
      const line = await pixelOf(page, await tokenColour(page, "--border"));
      const pixels = await screenshotPixels(page, {
        x: shelf.x + 2,
        y: shelf.y + shelf.height - 4,
        width: 1,
        height: 4,
      });
      const isLine = Array.from(
        { length: pixels.height },
        (_, row) => pixelAt(pixels, 1, row).join() === line.join(),
      );
      expect(isLine.filter(Boolean)).toHaveLength(2 * 3);
      expect(isLine.slice(0, 2 * 3).some(Boolean)).toBe(false);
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
