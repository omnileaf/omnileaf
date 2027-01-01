import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { ANDROID_WINDOWS } from "./android-dialogs.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { freshSampleLibraryOn, sampleTitleOf } from "./screens.ts";

const { sideways, upright } = ANDROID_WINDOWS;
const PHONE = { width: 412, height: 915 };
const SERIES_OF_CHAPTERS = sampleSeriesId(20);
const WIDEST_SHEET = 640;
const MORE_FOR_THE_LIBRARY = "More for the library";
const WINDOWS = [
  { held: "a phone", viewport: PHONE },
  { held: "an upright tablet", viewport: upright.viewport },
  { held: "a sideways tablet", viewport: sideways.viewport },
] as const;

const sample = freshSampleLibraryOn("android");
test.use({ platform: "android", backend: sample.backend, hasTouch: true });
test.beforeEach(() => {
  sample.startAfresh();
});

function hasRing(control: Locator): Promise<boolean> {
  return control.evaluate((element) => element.matches(":focus-visible"));
}

function libraryMore(page: Page): Locator {
  return page.getByRole("button", { name: MORE_FOR_THE_LIBRARY });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toContainText(
    sampleTitleOf(4),
  );
}

async function menuCloses(page: Page): Promise<void> {
  await expect(page.getByRole("menu")).toHaveCount(0);
}

test.describe("small moves on Android", { tag: "@native" }, () => {
  for (const { held, viewport } of WINDOWS) {
    test.describe(`on ${held}`, () => {
      test.use({ viewport });

      test("leaves no ring on a menu's button once a finger closes the menu", async ({
        page,
      }) => {
        await openLibrary(page);
        const more = libraryMore(page);
        await more.tap();
        await expect(page.getByRole("menu")).toBeVisible();

        await page.touchscreen.tap(viewport.width / 2, viewport.height * 0.75);

        await menuCloses(page);
        await expect(more).toBeFocused();
        expect(await hasRing(more)).toBe(false);
        await expect(page.getByRole("tooltip")).toHaveCount(0);
      });

      test("keeps the ring on a menu's button for someone using the keyboard", async ({
        page,
      }) => {
        await openLibrary(page);
        const more = libraryMore(page);
        await more.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("menu")).toBeVisible();

        await page.keyboard.press("Escape");

        await menuCloses(page);
        await expect(more).toBeFocused();
        expect(await hasRing(more)).toBe(true);
      });
    });
  }

  test.describe("on an upright tablet", () => {
    test.use({ viewport: upright.viewport });

    test("opens a chapter's actions in a sheet at most 640px wide, in the middle", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_OF_CHAPTERS}`);
      await page
        .getByRole("button", { name: /^More for Chapter/u })
        .first()
        .tap();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await settle(sheet);

      const { x, width } = await boxOf(sheet);

      expect(width).toBe(WIDEST_SHEET);
      expect(x).toBeCloseTo((upright.viewport.width - WIDEST_SHEET) / 2, 0);
    });
  });

  test.describe("on a sideways tablet", () => {
    test.use({ viewport: sideways.viewport });

    test("starts the list of Settings sections at the top, as the page beside it", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const sections = page.getByRole("navigation", {
        name: english.settings_sections_label,
      });
      await expect(sections).toBeVisible();

      expect((await boxOf(sections.locator(".."))).y).toBe(0);
    });

    test("keeps the list of Settings sections in place while a page scrolls", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const sections = page
        .getByRole("navigation", { name: english.settings_sections_label })
        .getByRole("link");
      await expect(sections.first()).toBeVisible();
      const { y } = await boxOf(sections.first());
      const main = page.getByRole("main");

      const scrolled = await main.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        return element.scrollTop;
      });

      expect(scrolled).toBeGreaterThan(0);
      expect((await boxOf(sections.first())).y).toBeCloseTo(y, 0);
    });

    test("reaches the last Settings section at the largest text", async ({
      page,
    }) => {
      await page.setViewportSize({
        width: sideways.viewport.width,
        height: 500,
      });
      await page.goto("/settings/reading");
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const last = page
        .getByRole("navigation", { name: english.settings_sections_label })
        .getByRole("link")
        .last();

      await last.tap();

      await expect(last).toHaveAttribute("aria-current", "page");
    });
  });
});
