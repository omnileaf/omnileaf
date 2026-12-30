import type { Locator, Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { sampleSeries } from "./series-catalog.ts";

const FOUND = sampleSeries(12);
const WORDS = "sample";
const WORDS_THAT_TURN_THE_ORDER = "samples";
const WORDS_THAT_DROP_THE_FIRST = "samplex";
const TURNED = FOUND.toReversed();

const IPADS = [
  ["upright", { width: 820, height: 1180 }],
  ["on its side", { width: 1180, height: 820 }],
] as const;
const IPHONE = { width: 390, height: 844 } as const;

let isTurned = false;

test.beforeEach(() => {
  isTurned = false;
});

test.use({
  platform: "ios",
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: FOUND, next: null }),
    librarySeriesCount: () => FOUND.length,
    librarySearch: (_after, { text }) => {
      if (text === WORDS_THAT_DROP_THE_FIRST) {
        return { series: foundByTitle(FOUND.slice(1)), next: null };
      }
      return {
        series: foundByTitle(
          isTurned || text === WORDS_THAT_TURN_THE_ORDER ? TURNED : FOUND,
        ),
        next: null,
      };
    },
    librarySearchCount: () => FOUND.length,
  },
});

function field(page: Page): Locator {
  return page.getByLabel("Search your library", { exact: true });
}

function rowAt(page: Page, place: number): Locator {
  return page.locator(
    `[data-search-results-pane] [aria-posinset="${String(place)}"]`,
  );
}

function pageOf(index: number): string {
  return `/series/${FOUND[index]?.id ?? ""}`;
}

async function search(page: Page): Promise<void> {
  await page.goto("/search");
  await field(page).fill(WORDS);
  await expect(rowAt(page, 1)).toContainText(FOUND[0]?.title ?? "");
}

/** The rows a key moves over, read from where the results are laid out. */
async function columns(page: Page): Promise<number> {
  return page
    .locator("[data-search-results-pane] ul")
    .first()
    .evaluate(
      (list) =>
        getComputedStyle(list).gridTemplateColumns.split(" ").filter(Boolean)
          .length,
    );
}

function describeKeys(
  device: string,
  viewport: { readonly width: number; readonly height: number },
): void {
  test.describe(`a keyboard in search on ${device}`, () => {
    test.use({ viewport });

    test("moves down a row with Arrow Down and opens the result with Enter", async ({
      page,
    }) => {
      await search(page);
      const across = await columns(page);

      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(pageOf(across));
    });

    test("moves with every arrow, Home and End", async ({ page }) => {
      await search(page);

      for (const key of [
        "ArrowDown",
        "ArrowDown",
        "ArrowUp",
        "End",
        "ArrowLeft",
        "Home",
        "ArrowRight",
        "ArrowRight",
      ]) {
        await page.keyboard.press(key);
      }
      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(pageOf(2));
    });

    test("opens nothing with Enter before a result is picked", async ({
      page,
    }) => {
      await search(page);

      await page.keyboard.press("Enter");

      await expect(field(page)).toBeFocused();
      await expect(page).toHaveURL("/search");
    });

    for (const [from, keys] of [
      ["the field", []],
      ["a result", ["ArrowDown", "ArrowDown"]],
    ] as const) {
      test(`goes back to the library with Escape from ${from}`, async ({
        page,
      }) => {
        await search(page);
        for (const key of keys) {
          await page.keyboard.press(key);
        }

        await page.keyboard.press("Escape");

        await expect(page).toHaveURL("/");
      });
    }

    test("goes on typing in the field while a result is picked", async ({
      page,
    }) => {
      await search(page);
      await page.keyboard.press("ArrowDown");

      await page.keyboard.type(" two");
      await page.keyboard.press("Backspace");

      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue(`${WORDS} tw`);
    });

    test("keeps the picked result picked when the next letter turns the order", async ({
      page,
    }) => {
      await search(page);
      await page.keyboard.press("ArrowDown");

      await page.keyboard.type("s");
      await expect(rowAt(page, 1)).toContainText(TURNED[0]?.title ?? "");
      await expect(rowAt(page, FOUND.length)).toBeInViewport();
      await expect(field(page)).toBeFocused();
      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(pageOf(0));
    });

    test("opens nothing with Enter once the picked result is no longer found", async ({
      page,
    }) => {
      await search(page);
      await page.keyboard.press("ArrowDown");

      await page.keyboard.type("x");
      await expect(rowAt(page, 1)).toContainText(FOUND[1]?.title ?? "");
      await page.keyboard.press("Enter");

      await expect(field(page)).toBeFocused();
      await expect(page).toHaveURL("/search");
    });

    test("opens the picked result after the library changes around it", async ({
      page,
    }) => {
      await search(page);
      await page.keyboard.press("ArrowDown");

      isTurned = true;
      await emitFakeEvent(page, "library-changed");
      await expect(rowAt(page, 1)).toContainText(TURNED[0]?.title ?? "");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(pageOf(FOUND.length - 1));
    });
  });
}

for (const [way, viewport] of IPADS) {
  describeKeys(`an iPad ${way}`, viewport);
}

test.describe("on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "webkit", "an iPhone's keyboard");
  });

  describeKeys("an iPhone", IPHONE);
});
