import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  test,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

interface LongList {
  readonly name: string;
  readonly path: string;
  readonly width: number;
  readonly backend: FakeBackend;
  readonly list: string;
  readonly count: number;
  readonly platforms: readonly Platform[];
  /** Where these keys go from cover to cover instead of scrolling. */
  readonly goesByItem: readonly Platform[];
}

const WIDE = 1280;
const NARROW = 560;
const HEIGHT = 800;
const SERIES = 400;
const BOOKS = 200;
const KEYS = [
  { key: "ArrowDown", presses: 50, scrollsAlways: false },
  { key: "ArrowUp", presses: 50, scrollsAlways: false },
  { key: "PageDown", presses: 4, scrollsAlways: true },
  { key: "PageUp", presses: 4, scrollsAlways: true },
  { key: "End", presses: 1, scrollsAlways: false },
  { key: "Home", presses: 1, scrollsAlways: false },
] as const;

const LISTS: readonly LongList[] = [
  {
    name: "the library's covers",
    path: "/",
    width: WIDE,
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: pagedSeries(() => sampleSeries(SERIES)),
      librarySeriesCount: () => SERIES,
    },
    list: "Series",
    count: SERIES,
    platforms: ["linux", "windows"],
    goesByItem: ["linux", "windows"],
  },
  {
    name: "a series' covers",
    path: `/series/${SERIES_ID}`,
    width: WIDE,
    backend: new SectionShelf([
      ...volumes(...Array.from({ length: BOOKS }, (_, index) => index + 1)),
      ...chapters(1),
    ]).backend(),
    list: "Volumes",
    count: BOOKS,
    platforms: ["linux", "macos"],
    goesByItem: [],
  },
  {
    name: "a narrow window's books",
    path: `/series/${SERIES_ID}`,
    width: NARROW,
    backend: new FakeShelf(
      Array.from({ length: BOOKS }, () => ({ state: "read" }) as const),
    ).backend(),
    list: "Books",
    count: BOOKS,
    platforms: ["linux"],
    goesByItem: [],
  },
];

function main(page: Page): Locator {
  return page.getByRole("main");
}

function focusedItem(page: Page): Locator {
  return page.locator("li[aria-posinset]:focus-within");
}

async function placeFocused(page: Page): Promise<number> {
  return Number(await focusedItem(page).getAttribute("aria-posinset"));
}

/** Loads all of a list a page at a time and puts the focus on the item in the middle of it. */
async function focusHalfwayDown(page: Page, list: Locator): Promise<number> {
  const last = list.getByRole("listitem").last();
  await expect(last).toBeVisible();
  await expect
    .poll(async () => {
      await main(page).evaluate((screen) => {
        screen.scrollTo({ top: screen.scrollHeight });
      });
      await framesPassed(page);
      return Promise.all([
        last.getAttribute("aria-posinset"),
        last.getAttribute("aria-setsize"),
      ]).then(([place, size]) => place === size);
    })
    .toBe(true);
  await main(page).evaluate((screen) => {
    screen.scrollTo({ top: screen.scrollHeight / 2 });
  });
  await framesPassed(page);
  await list.evaluate((element) => {
    const middle = window.innerHeight / 2;
    [...element.children]
      .find((item) => item.getBoundingClientRect().bottom > middle)
      ?.querySelector<HTMLElement>("a[href]")
      ?.focus({ preventScroll: true });
  });
  return placeFocused(page);
}

for (const shown of LISTS) {
  for (const platform of shown.platforms) {
    test.describe(`${shown.name} on ${platform}`, () => {
      test.use({
        platform,
        viewport: { width: shown.width, height: HEIGHT },
        backend: { ...shown.backend, appInfo: () => fakeAppInfo(platform) },
      });

      for (const { key, presses, scrollsAlways } of KEYS) {
        const scrolls = scrollsAlways || !shown.goesByItem.includes(platform);

        test(`${scrolls ? "scrolls on past the focused item" : "goes from item to item"} with ${key}, and Tab goes on from it`, async ({
          page,
        }) => {
          await page.goto(shown.path);
          const list = page.getByRole("list", {
            name: shown.list,
            exact: true,
          });
          const from = await focusHalfwayDown(page, list);

          for (let pressed = 0; pressed < presses; pressed += 1) {
            await page.keyboard.press(key);
            await framesPassed(page);
          }

          if (scrolls) {
            await expect
              .poll(async () => {
                const box = await focusedItem(page).boundingBox();
                return box === null
                  ? 0
                  : Math.abs(box.y + box.height / 2 - HEIGHT / 2);
              })
              .toBeGreaterThan(HEIGHT);
            expect(await placeFocused(page)).toBe(from);
          } else {
            await expect.poll(() => placeFocused(page)).not.toBe(from);
            await expect(page.locator("li :focus")).toBeInViewport();
          }
          const place = await placeFocused(page);
          const isAtEnd = place === shown.count;

          await page.keyboard.press(isAtEnd ? "Shift+Tab" : "Tab");

          const beside = isAtEnd ? place - 1 : place + 1;
          expect([place, beside]).toContain(await placeFocused(page));
          await expect(page.locator("li :focus")).toBeInViewport();
        });
      }
    });
  }
}

test.describe("a book's own menu in a narrow window", () => {
  test.use({
    platform: "linux",
    viewport: { width: NARROW, height: HEIGHT },
    backend: {
      ...new FakeShelf(
        Array.from({ length: BOOKS }, () => ({ state: "read" }) as const),
      ).backend(),
      appInfo: () => fakeAppInfo("linux"),
    },
  });

  test("opens in view with Enter once the page has scrolled on, and gives the focus back", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    const list = page.getByRole("list", { name: "Books", exact: true });
    const from = await focusHalfwayDown(page, list);
    const more = focusedItem(page).getByRole("button", { name: /^More/ });
    await more.evaluate((button) => {
      button.focus({ preventScroll: true });
    });
    for (let pressed = 0; pressed < 4; pressed += 1) {
      await page.keyboard.press("PageDown");
      await framesPassed(page);
    }

    await page.keyboard.press("Enter");

    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await framesPassed(page);
    await expect(menu).toBeInViewport();

    await page.keyboard.press("Escape");

    await expect(menu).toHaveCount(0);
    expect(await placeFocused(page)).toBe(from);
  });
});
