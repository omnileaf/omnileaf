import type { Locator, Page } from "@playwright/test";

import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import { defaultLibraryView } from "../../src/lib/library/library-view.ts";
import {
  boxOf,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { devToolsFinger } from "./touch-finger.ts";

const STATUS_BAR = 24;
const SMALL_BAR_BOTTOM = 88;
const SCROLL_DISTANCE = 600;
const WHEEL_STEPS = 12;
const FINGER_STEPS = 12;
const FINGER_TRAVEL = 400;
const FINGER_X = 195;
const FINGER_Y = 600;
const BAR_TEXT_START = 16;
const BAR_TITLE = { top: 34, height: 28, size: "22px" };
const BAR_COUNT = { top: 62, height: 16, size: "12px" };
const LAYOUT_ROUNDING_PX = 0.5;
const MOST_SHIFT_TABS = 80;
const MENU_END = 378;
const MENU_TOP = 76;
const FILTERED_SERIES = sampleSeries(30);
const FILTERED_LISTING = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, formats: ["manga" as const] },
};
const FIRST_COVER_WITHOUT_TABS = 168;
const LARGE_TEXT = 1.3;
const LARGE_TITLE_TOP = 88;
const LARGE_TABS_TOP = 171.6;
const COVERS_UNDER_TABS = 8;
const ADD_FOLDER = { height: 40, inline: 16, glyph: 20 };

interface ScrollFrame {
  readonly scrolled: number;
  readonly tabsTop: number;
}

declare global {
  interface Window {
    __omnileafScrollFrames?: ScrollFrame[];
  }
}

async function underStatusBar(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((top) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-top",
        `${String(top)}px`,
      );
    });
  }, STATUS_BAR);
}

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function firstCover(page: Page): Locator {
  return seriesList(page)
    .getByRole("listitem")
    .first()
    .getByRole("link")
    .first();
}

function tabs(page: Page): Locator {
  return page.getByRole("tablist", { name: "Categories" });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(firstCover(page)).toBeVisible();
}

async function recordScrollFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frames: ScrollFrame[] = [];
    window.__omnileafScrollFrames = frames;
    const main = document.querySelector("main");
    const record = (): void => {
      const row = document.querySelector("main [role=tablist]");
      if (main !== null && row !== null) {
        frames.push({
          scrolled: main.scrollTop,
          tabsTop: row.getBoundingClientRect().top,
        });
      }
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
}

async function scrollFrames(page: Page): Promise<ScrollFrame[]> {
  await framesPassed(page);
  return page.evaluate(() => window.__omnileafScrollFrames ?? []);
}

async function scrollByWheel(page: Page): Promise<void> {
  await page.mouse.move(FINGER_X, FINGER_Y);
  for (let step = 0; step < WHEEL_STEPS; step += 1) {
    await page.mouse.wheel(0, SCROLL_DISTANCE / WHEEL_STEPS);
    await framesPassed(page);
  }
}

async function scrollByTouch(page: Page): Promise<void> {
  const finger = await devToolsFinger(
    page,
    { x: FINGER_X, y: FINGER_Y },
    { steps: FINGER_STEPS, afterEachMove: () => framesPassed(page) },
  );
  await finger.to(0, -FINGER_TRAVEL);
  await finger.release();
}

async function bottomOf(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.y + box.height;
}

async function focusFirstWholeCover(
  page: Page,
  rowBottom: number,
): Promise<void> {
  await page.evaluate((under) => {
    const covers = [
      ...document.querySelectorAll<HTMLElement>("main a[href^='/series/']"),
    ].filter((cover) => cover.closest("[inert]") === null);
    const firstWhole = covers.findIndex(
      (cover, at) =>
        at > 0 &&
        cover.getBoundingClientRect().top >= under &&
        (covers[at - 1]?.getBoundingClientRect().top ?? 0) < under,
    );
    covers[firstWhole]?.focus({ preventScroll: true });
  }, rowBottom);
}

async function focusedTop(page: Page): Promise<number> {
  return page.evaluate(
    () => document.activeElement?.getBoundingClientRect().top ?? 0,
  );
}

async function scrolledBy(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => main.scrollTop);
}

async function shiftTabIntoHead(
  page: Page,
): Promise<readonly [number, number]> {
  const isInHead = (): Promise<boolean> =>
    page.evaluate(
      () => document.activeElement?.closest("[data-library-head]") != null,
    );
  for (let step = 0; step < MOST_SHIFT_TABS; step += 1) {
    const before = await scrolledBy(page);
    await page.keyboard.press("Shift+Tab");
    if (await isInHead()) {
      await framesPassed(page);
      return [before, await scrolledBy(page)];
    }
  }
  throw new Error("Shift+Tab never reached the tab row");
}

async function lineOf(text: Locator): Promise<{
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly size: string;
  readonly opacity: string;
}> {
  const box = await boxOf(text);
  const style = await text.evaluate((element) => {
    const shown = element.closest("[aria-hidden=true]") ?? element;
    return {
      size: getComputedStyle(element).fontSize,
      opacity: getComputedStyle(shown).opacity,
    };
  });
  return { x: box.x, y: box.y, height: box.height, ...style };
}

test.describe(
  "the top of an Android phone's library under its status bar",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android phones' library");
      await serveSampleArt(page);
      await underStatusBar(page);
    });

    test.describe("with categories", () => {
      test.use({ backend: sampleLibraryOn("android") });

      for (const [input, scroll] of [
        ["the wheel", scrollByWheel],
        ["a finger", scrollByTouch],
      ] as const) {
        test(`pins the tab row under the small top bar while ${input} scrolls the covers`, async ({
          page,
        }) => {
          await openLibrary(page);
          await recordScrollFrames(page);

          await scroll(page);
          const frames = await scrollFrames(page);

          expect(
            frames.filter(({ tabsTop }) => tabsTop < SMALL_BAR_BOTTOM),
          ).toEqual([]);
          expect(frames.at(-1)?.tabsTop).toBe(SMALL_BAR_BOTTOM);
          expect(frames.at(-1)?.scrolled).toBeGreaterThan(SMALL_BAR_BOTTOM);
        });
      }

      test("lifts the pinned tab row with the small top bar, in its colour", async ({
        page,
      }) => {
        await openLibrary(page);

        await scrollByWheel(page);
        const bar = page.locator("[data-title-bar]");

        await expect(page.locator("[data-library-head]")).toHaveCSS(
          "background-color",
          await bar.evaluate(
            (element) => getComputedStyle(element).backgroundColor,
          ),
        );
      });

      test("folds the count under the title as the small top bar's second line", async ({
        page,
      }) => {
        await openLibrary(page);
        const count = await page
          .locator("main header [data-slot=series-count]")
          .innerText();

        await scrollByWheel(page);
        const bar = page.locator("[data-title-bar]");
        const lines = {
          title: await lineOf(bar.getByText("Library", { exact: true })),
          count: await lineOf(bar.getByText(count, { exact: true })),
        };

        expect(lines).toEqual({
          title: {
            x: BAR_TEXT_START,
            y: BAR_TITLE.top,
            height: BAR_TITLE.height,
            size: BAR_TITLE.size,
            opacity: "1",
          },
          count: {
            x: BAR_TEXT_START,
            y: BAR_COUNT.top,
            height: BAR_COUNT.height,
            size: BAR_COUNT.size,
            opacity: "1",
          },
        });
      });

      test("opens More right under its button, 12px in from the screen's end", async ({
        page,
      }) => {
        await openLibrary(page);

        await page
          .getByRole("button", { name: "More for the library" })
          .click();
        const menu = await boxOf(page.getByRole("menu"));

        expect({ end: menu.x + menu.width, y: menu.y }).toEqual({
          end: MENU_END,
          y: MENU_TOP,
        });
      });

      test("keeps the tab row under the bar's count line at the largest text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openLibrary(page);
        const count = await page
          .locator("main header [data-slot=series-count]")
          .innerText();

        await scrollByWheel(page);
        const bar = page.locator("[data-title-bar]");
        const barBox = await boxOf(bar);
        const line = await boxOf(bar.getByText(count, { exact: true }));
        const row = await boxOf(tabs(page));

        expect(row.y).toBeGreaterThanOrEqual(
          barBox.y + barBox.height - LAYOUT_ROUNDING_PX,
        );
        expect(line.y + line.height).toBeLessThanOrEqual(
          row.y + LAYOUT_ROUNDING_PX,
        );
      });

      test("brings a cover reached with Shift+Tab into view below the pinned tab row", async ({
        page,
      }) => {
        await openLibrary(page);
        await scrollByWheel(page);
        const under = await bottomOf(tabs(page));
        await focusFirstWholeCover(page, under);

        await page.keyboard.press("Shift+Tab");

        expect(await focusedTop(page)).toBeGreaterThanOrEqual(
          under - LAYOUT_ROUNDING_PX,
        );
      });

      test("leaves the covers where they are when Shift+Tab reaches the pinned tab row", async ({
        page,
      }) => {
        await openLibrary(page);
        await scrollByWheel(page);
        await focusFirstWholeCover(page, await bottomOf(tabs(page)));

        const [before, after] = await shiftTabIntoHead(page);

        expect(after).toBe(before);
      });

      test("leaves the covers where they are when Sort and filter closes", async ({
        page,
      }) => {
        await openLibrary(page);
        await scrollByWheel(page);
        const before = await scrolledBy(page);

        await page.getByRole("button", { name: "Sort and filter" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();
        await framesPassed(page);

        expect(await scrolledBy(page)).toBe(before);
      });

      test("names its search action Search the library", async ({ page }) => {
        await openLibrary(page);

        await expect(
          page
            .locator("[data-title-bar]")
            .getByRole("link", { name: "Search the library", exact: true }),
        ).toBeVisible();
      });

      test.describe("at large text", () => {
        test.beforeEach(async ({ page }) => {
          await setTextScale(page, LARGE_TEXT);
        });

        test("sets the title, the tabs and the covers where the board does", async ({
          page,
        }) => {
          await openLibrary(page);

          const title = await boxOf(
            page.getByRole("heading", { level: 1, name: "Library" }),
          );
          const row = await boxOf(tabs(page));
          const cover = await boxOf(firstCover(page));

          expect(title.y).toBe(LARGE_TITLE_TOP);
          expect(row.y).toBeCloseTo(LARGE_TABS_TOP, 0);
          expect(cover.y - (row.y + row.height)).toBe(COVERS_UNDER_TABS);
        });
      });
    });

    test.describe("in the list display", () => {
      test.use({
        backend: {
          ...sampleLibraryOn("android"),
          libraryView: () => ({
            ...defaultLibraryView("android"),
            display: "list" as const,
          }),
        },
      });

      test("brings a row reached with Shift+Tab into view below the pinned tab row", async ({
        page,
      }) => {
        await openLibrary(page);
        await scrollByWheel(page);
        const under = await bottomOf(tabs(page));
        await focusFirstWholeCover(page, under);

        await page.keyboard.press("Shift+Tab");

        expect(await focusedTop(page)).toBeGreaterThanOrEqual(
          under - LAYOUT_ROUNDING_PX,
        );
      });
    });

    test.describe("with a filter on", () => {
      test.use({
        backend: {
          ...sampleLibraryOn("android"),
          libraryListing: () => FILTERED_LISTING,
          librarySeries: pagedSeries(() => FILTERED_SERIES),
          librarySeriesCount: () => FILTERED_SERIES.length,
        },
      });

      test("scrolls the filter chips away with the covers while the tab row stays", async ({
        page,
      }) => {
        await openLibrary(page);
        const chips = page.getByRole("list", { name: "Filters in use" });
        await expect(chips).toBeVisible();

        await scrollByWheel(page);
        const row = await boxOf(tabs(page));
        const chipsBox = await boxOf(chips);

        expect(row.y).toBe(SMALL_BAR_BOTTOM);
        expect(chipsBox.y + chipsBox.height).toBeLessThan(row.y);
      });
    });

    test.describe("without categories", () => {
      const sample = sampleLibraryOn("android");
      test.use({ backend: { ...sample, libraryCategories: () => [] } });

      test("starts the covers 168px down, under the count line", async ({
        page,
      }) => {
        await openLibrary(page);

        const cover = await boxOf(firstCover(page));

        expect(cover.y).toBe(FIRST_COVER_WITHOUT_TABS);
      });
    });

    test.describe("while it loads", () => {
      const loading = sampleLibraryOn("android", { library: "loading" });
      test.use({ backend: { ...loading, libraryCategories: () => [] } });

      test("starts the skeleton covers 168px down when there is no tab row", async ({
        page,
      }) => {
        await page.goto("/");
        const skeleton = page
          .getByRole("status", { name: "Loading your library" })
          .locator("[data-slot=skeleton]")
          .first();
        await expect(skeleton).toBeVisible();

        const cover = await boxOf(skeleton);

        expect(cover.y).toBe(FIRST_COVER_WITHOUT_TABS);
      });
    });

    test.describe("while its covers load", () => {
      test.use({ backend: sampleLibraryOn("android", { library: "loading" }) });

      test("keeps the count line and the tab row over the skeleton covers", async ({
        page,
      }) => {
        await page.goto("/");
        const skeleton = page
          .getByRole("status", { name: "Loading your library" })
          .locator("[data-slot=skeleton]")
          .first();
        await expect(skeleton).toBeVisible();

        await expect(
          page.locator("main header [data-slot=series-count]"),
        ).toHaveText(/^\d+ series$/);
        const row = await boxOf(tabs(page));
        const cover = await boxOf(skeleton);

        expect(cover.y).toBe(row.y + row.height + COVERS_UNDER_TABS);
      });
    });

    test.describe("when it is empty", () => {
      test.use({ backend: sampleLibraryOn("android", { library: "empty" }) });

      test("leads Add a folder with the folder-with-plus glyph at 20px", async ({
        page,
      }) => {
        await page.goto("/");
        const button = page.getByRole("button", { name: "Add a folder" });
        await expect(button).toBeVisible();

        const glyph = button.locator("[data-icon=folder-plus]");
        const box = await boxOf(button);
        const icon = await boxOf(glyph);

        expect({
          height: box.height,
          inlineStart: icon.x - box.x,
          glyph: [icon.width, icon.height],
        }).toEqual({
          height: ADD_FOLDER.height,
          inlineStart: ADD_FOLDER.inline,
          glyph: [ADD_FOLDER.glyph, ADD_FOLDER.glyph],
        });
        await expect(button).toHaveCSS(
          "padding-inline-end",
          `${String(ADD_FOLDER.inline)}px`,
        );
      });
    });
  },
);
