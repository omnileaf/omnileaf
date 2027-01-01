import type { Locator, Page } from "@playwright/test";

import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";

import {
  boxOf,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  expectClearOfHomeBar,
  expectReachable,
  keepNotch,
  pressedUnderNotch,
  SIDEWAYS_SIZES,
  UPRIGHT,
} from "./iphone-sideways.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const BOTH_SIDES = { left: 59, right: 59 };
const MOST_OF_IT = 0.6;
const GONE_SERIES = "/series/0190a3e4-0000-8000-8000-00000000ffff";
const NOTHING_LEFT = {
  ...NEW_LIBRARY_LISTING,
  filter: {
    ...NEW_LIBRARY_LISTING.filter,
    formats: ["book" as const],
    languages: ["fr"],
  },
};

const EMPTY_PAGES = [
  {
    name: "filters that leave nothing",
    path: "/",
    backend: {
      ...sampleLibraryOn("ios"),
      libraryListing: () => NOTHING_LEFT,
    },
    action: "Clear all filters",
  },
  {
    name: "a creator without series",
    path: "/creator/Nobody",
    backend: sampleLibraryOn("ios"),
    action: "Back to the library",
  },
  {
    name: "a series that isn't in the library",
    path: GONE_SERIES,
    backend: sampleLibraryOn("ios"),
    action: "Back to the library",
  },
  {
    name: "a history with nothing read",
    path: "/history",
    backend: sampleLibraryOn("ios", { library: "empty" }),
    action: "Go to the library",
  },
];

testOnlyInItsWebview("ios");
test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");

function wayOut(page: Page, name: string): Locator {
  return page
    .getByRole("main")
    .getByRole("region")
    .getByRole("button", { name })
    .or(page.getByRole("main").getByRole("region").getByRole("link", { name }));
}

async function openSortAndFilter(page: Page): Promise<Locator> {
  await serveSampleArt(page);
  await page.goto("/");
  const more = page
    .getByRole("button", { name: "More for the library" })
    .filter({ visible: true });
  await expect.poll(() => isUncovered(more)).toBe(true);
  await more.click();
  await page.getByRole("menuitem", { name: "Sort and filter" }).click();
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

for (const viewport of SIDEWAYS_SIZES) {
  test.describe(
    `at ${String(viewport.width)} by ${String(viewport.height)}`,
    { tag: "@native" },
    () => {
      test.use({ viewport });

      for (const { name, path, backend, action } of EMPTY_PAGES) {
        test.describe(name, () => {
          test.use({ backend });

          test("shows its way out above the tab bar", async ({ page }) => {
            await keepNotch(page);
            await page.goto(path);
            const button = wayOut(page, action);
            await expect(button).toBeVisible();

            const bar = await boxOf(
              page.getByRole("navigation", { name: "Main" }),
            );
            const box = await boxOf(button);
            expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
            expect(await isUncovered(button)).toBe(true);
          });

          test("scrolls to its way out at the largest text", async ({
            page,
          }) => {
            await setTextScale(page, LARGEST_TEXT_SCALE);
            await keepNotch(page);
            await page.goto(path);
            const button = wayOut(page, action);
            await expect(button).toBeVisible();

            await expectReachable(button);
            expect(await sidewaysOverflow(page)).toEqual([]);
            expect(await pressedUnderNotch(page, BOTH_SIDES)).toEqual([]);
          });
        });
      }

      test.describe("Sort and filter", () => {
        test.use({ backend: sampleLibraryOn("ios") });

        test("shows the filters as it opens", async ({ page }) => {
          await keepNotch(page);
          const sheet = await openSortAndFilter(page);

          const choices = await boxOf(sheet.locator("[data-sheet-body]"));

          expect(choices.height).toBeGreaterThan(viewport.height * MOST_OF_IT);
          await expect
            .poll(() =>
              isUncovered(sheet.getByRole("button", { name: "Reset" })),
            )
            .toBe(true);
          await expect(
            sheet.getByText("Filter", { exact: true }),
          ).toBeInViewport();
        });

        test("ends in the button that shows the series", async ({ page }) => {
          await keepNotch(page);
          const sheet = await openSortAndFilter(page);
          const show = sheet.getByRole("button", {
            name: /^Show \d+ series$/u,
          });

          await expectReachable(show);
          await expectClearOfHomeBar(show);
          await show.click();

          await expect(sheet).toBeHidden();
        });

        test("keeps its place in the filters when the phone turns", async ({
          page,
        }) => {
          await keepNotch(page);
          const sheet = await openSortAndFilter(page);
          const choices = sheet.locator("[data-sheet-body]");
          const scrolled = await choices.evaluate((body) => {
            body.scrollTop = body.clientHeight / 2;
            return body.scrollTop;
          });
          expect(scrolled).toBeGreaterThan(0);

          await page.setViewportSize(UPRIGHT);

          const show = sheet.getByRole("button", {
            name: /^Show \d+ series$/u,
          });
          await expect(show).toHaveCount(1);
          await expect.poll(() => isUncovered(show)).toBe(true);
          await expectClearOfHomeBar(show);
          await expect
            .poll(() => choices.evaluate((body) => body.scrollTop))
            .toBeGreaterThan(0);
        });
      });
    },
  );
}
