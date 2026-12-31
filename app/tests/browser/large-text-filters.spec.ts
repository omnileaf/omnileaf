import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import type { LibraryListing } from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const SERIES = sampleSeries(30);
const LONG_SORT = "timeLeft";
const FILTERED: LibraryListing = {
  ...NEW_LIBRARY_LISTING,
  sort: { by: LONG_SORT, direction: "ascending" },
  filter: { ...NEW_LIBRARY_LISTING.filter, formats: ["manga"] },
};
const LARGE = 1200;
const SEARCH_CHIP = 30;
const OUTLINED_FIELD = 56;
const MENU_ROW = 48;
const ROUNDING_PX = 0.5;
const SCROLL_ROUNDING_PX = 1;
const COUNT = 16;
const LEAST_ICON_FOOT = 5;
const SORT_NAMES = [
  english.library_sort_title,
  english.library_sort_last_read,
  english.library_sort_date_added,
  english.library_sort_last_updated,
  english.library_sort_unread_count,
  english.library_sort_time_left,
];

const WINDOWS = [
  { platform: "android", held: "a phone on its side", size: [800, 360] },
  { platform: "android", held: "an upright phone", size: [390, 844] },
  { platform: "android", held: "a tablet on its side", size: [1280, 800] },
  { platform: "ios", held: "an upright phone", size: [390, 844] },
  { platform: "linux", held: "a window", size: [1000, 700] },
  { platform: "windows", held: "a window", size: [1000, 700] },
  { platform: "macos", held: "a window", size: [1000, 700] },
] as const;

const LARGE_TEXTS = [
  { by: "the app's text size", isTheApps: true },
  { by: "Android's font size", isTheApps: false },
] as const;

function backendOn(platform: (typeof WINDOWS)[number]["platform"]) {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo(platform),
    libraryListing: () => FILTERED,
    librarySeries: pagedSeries(() => SERIES),
    librarySeriesCount: () => SERIES.length,
  };
}

function filtersInUse(page: Page): Locator {
  return page.getByRole("list", { name: english.library_filters_in_use });
}

function filterButton(page: Page) {
  const button = page.getByRole("button", { name: /^Sort and filter/u });
  return {
    button,
    icon: button.locator("svg, [data-icon]"),
    count: button.getByText("1", { exact: true }).filter({ visible: true }),
  };
}

/** How far the first words in a part reach past its top and bottom edges. */
function wordsPast(part: Locator): Promise<number> {
  return part.evaluate((element) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let text = texts.nextNode();
    while (text !== null && text.textContent?.trim() === "") {
      text = texts.nextNode();
    }
    if (text === null) {
      throw new Error("the part has no words");
    }
    const box = element.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(text);
    const lines = words.getBoundingClientRect();
    return Math.max(box.top - lines.top, lines.bottom - box.bottom);
  });
}

/** How far a menu row and its words reach past the part of the menu a reader sees. */
function pastTheMenu(row: Locator): Promise<{ row: number; words: number }> {
  return row.evaluate((element) => {
    const menu = element.closest("[data-select-viewport]");
    const name = element.querySelector("span");
    if (menu === null || name === null) {
      throw new Error("the row is not in a menu");
    }
    const seen = menu.getBoundingClientRect();
    const top = Math.max(seen.top, 0);
    const bottom = Math.min(seen.bottom, innerHeight);
    const past = (part: Element): number => {
      const box = part.getBoundingClientRect();
      return Math.max(top - box.top, box.bottom - bottom);
    };
    return { row: past(element), words: past(name) };
  });
}

for (const { platform, held, size } of WINDOWS) {
  const [width, height] = size;

  test.describe(`a filter in use in ${held} on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      platform,
      viewport: { width, height },
      backend: backendOn(platform),
    });

    test("keeps its words inside its chip at 200% text", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/");
      const chips = filtersInUse(page);
      const chip = chips.getByRole("listitem").first();
      await expect(chip).toBeVisible();

      expect(await wordsPast(chip)).toBeLessThanOrEqual(0);
      expect(await textClippedUnmarked(page)).toEqual([]);
      const clearAll = page.getByRole("button", {
        name: english.library_clear_all,
        exact: true,
      });
      expect(await wordsPast(clearAll)).toBeLessThanOrEqual(0);
    });
  });
}

test.describe("a filter in use at the usual text size", () => {
  testOnlyInItsWebview("linux");
  test.use({
    platform: "linux",
    viewport: { width: 1000, height: 700 },
    backend: backendOn("linux"),
  });

  test("keeps its chip as tall as a search chip", async ({ page }) => {
    await page.goto("/");
    const chip = filtersInUse(page).getByRole("listitem").first();

    expect((await boxOf(chip)).height).toBe(SEARCH_CHIP);
  });
});

for (const { held, size } of WINDOWS.filter(
  ({ platform }) => platform === "android",
)) {
  const [width, height] = size;

  test.describe(`the filter button on ${held}`, { tag: "@native" }, () => {
    testOnlyInItsWebview("android");
    test.use({
      platform: "android",
      viewport: { width, height },
      backend: backendOn("android"),
    });
    test.skip(width >= LARGE, "a large window counts beside the button's name");

    test("counts the filters on its icon as every Android count does", async ({
      page,
    }) => {
      await page.goto("/");
      const { count } = filterButton(page);

      expect((await boxOf(count)).height).toBe(COUNT);
      await expect(count).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-bar-badge"),
      );
    });

    test("keeps its icon's foot in sight under the count at 200% text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/");
      const { button, icon, count } = filterButton(page);

      const [buttonBox, iconBox, countBox] = await Promise.all([
        boxOf(button),
        boxOf(icon),
        boxOf(count),
      ]);

      expect(
        iconBox.y + iconBox.height - (countBox.y + countBox.height),
      ).toBeGreaterThanOrEqual(LEAST_ICON_FOOT);
      expect(countBox.x + countBox.width).toBeLessThanOrEqual(
        buttonBox.x + buttonBox.width + ROUNDING_PX,
      );
    });
  });
}

async function openSortBy(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("button", { name: /^Sort and filter/u }).click();
  const panel = page.getByRole("dialog", {
    name: english.library_filter_and_sort,
  });
  await settle(panel);
  return panel.getByRole("combobox", { name: english.library_sort_by });
}

for (const { held, size } of WINDOWS.filter(
  ({ platform }) => platform === "android",
)) {
  const [width, height] = size;

  test.describe(`Sort by on ${held}`, { tag: "@native" }, () => {
    testOnlyInItsWebview("android");
    test.use({
      platform: "android",
      viewport: { width, height },
      backend: backendOn("android"),
    });

    for (const { by, isTheApps } of LARGE_TEXTS) {
      test(`shows its whole value at 200% by ${by}`, async ({
        page,
        isMobile,
      }) => {
        test.skip(
          !isTheApps && !isMobile,
          "a desktop browser never zooms type alone",
        );
        if (isTheApps) {
          await setTextScale(page, LARGEST_TEXT_SCALE);
        }
        const sortBy = await openSortBy(page);
        if (!isTheApps) {
          await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
        }
        const value = sortBy.getByText(english.library_sort_time_left, {
          exact: true,
        });
        await value.scrollIntoViewIfNeeded();

        const cut = await value.evaluate((words) => [
          words.scrollWidth - words.clientWidth,
          words.scrollHeight - words.clientHeight,
        ]);

        expect(Math.max(...cut)).toBeLessThanOrEqual(1);
        const field = await boxOf(sortBy);
        const words = await boxOf(value);
        expect(words.y).toBeGreaterThanOrEqual(field.y - ROUNDING_PX);
        expect(words.y + words.height).toBeLessThanOrEqual(
          field.y + field.height + ROUNDING_PX,
        );
        expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      });
    }

    for (const { by, isTheApps } of LARGE_TEXTS) {
      test(`reads every name whole in its menu at 200% by ${by}`, async ({
        page,
        isMobile,
      }) => {
        test.skip(
          !isTheApps && !isMobile,
          "a desktop browser never zooms type alone",
        );
        if (isTheApps) {
          await setTextScale(page, LARGEST_TEXT_SCALE);
        }
        const sortBy = await openSortBy(page);
        if (!isTheApps) {
          await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
        }

        await sortBy.click();
        const menu = page.getByRole("listbox");
        await settle(menu);

        for (const name of SORT_NAMES) {
          const words = menu.getByText(name, { exact: true });
          await words.scrollIntoViewIfNeeded();
          const cut = await words.evaluate((element) => [
            element.scrollWidth - element.clientWidth,
            element.scrollHeight - element.clientHeight,
          ]);
          expect(Math.max(...cut), name).toBeLessThanOrEqual(0);
          const row = menu.getByRole("option", { name, exact: true });
          expect(await wordsPast(row), name).toBeLessThanOrEqual(0);
        }
      });
    }

    test("still picks a sort by its letter and by the arrows at 200% text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const sortBy = await openSortBy(page);
      await sortBy.focus();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("listbox");
      await settle(menu);
      const marked = menu.locator("[data-highlighted]");
      await expect(marked).toHaveText(english.library_sort_time_left);

      await page.keyboard.press("l");
      await expect(marked).toHaveText(english.library_sort_last_updated);
      await expect(marked).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("ArrowDown");
      await expect(marked).toHaveText(english.library_sort_unread_count);
      await expect(marked).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Enter");

      await expect(sortBy).toHaveText(english.library_sort_unread_count);
    });

    test("keeps a one-line name's row 48px tall", async ({ page }) => {
      const sortBy = await openSortBy(page);

      await sortBy.click();
      const menu = page.getByRole("listbox");
      await settle(menu);

      for (const row of await menu.getByRole("option").all()) {
        expect((await boxOf(row)).height).toBe(MENU_ROW);
      }
    });

    test("shows the chosen sort in its menu at 200% text", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const sortBy = await openSortBy(page);

      await sortBy.click();
      const menu = page.getByRole("listbox");
      await settle(menu);

      const chosen = menu.getByRole("option", { selected: true });
      await expect(chosen).toBeInViewport();
      const past = await pastTheMenu(chosen);
      expect(past.words, "every word is in view").toBeLessThanOrEqual(0);
      expect(
        past.row,
        "the row's edge is in view, give or take the pixel a scroll rounds to",
      ).toBeLessThanOrEqual(SCROLL_ROUNDING_PX);
    });

    test("keeps a one-line value 56px tall", async ({ page }) => {
      const sortBy = await openSortBy(page);

      expect((await boxOf(sortBy)).height).toBe(OUTLINED_FIELD);
    });
  });
}
