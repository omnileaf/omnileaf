import type { Locator, Page } from "@playwright/test";

import type { StorageUse } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { sampleSeries } from "./series-catalog.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const GAP = 16;
const GIGABYTE = 1_000_000_000;
const LIBRARY = sampleSeries(9);
const LOW_SPACE = "Almost out of space";
const MARK_FAILED = "Couldn’t mark those books. Try again.";
const ROUNDING = 0.5;
const LIBRARY_LENGTHS = [
  { name: "a Library longer than the screen", count: 30 },
  { name: "a Library shorter than the screen", count: 2 },
] as const;
const TEXT_SIZES = [
  { name: "the default text size", scale: 1 },
  { name: "the largest text size", scale: LARGEST_TEXT_SCALE },
] as const;
const LOW: StorageUse = {
  omnileafBytes: 1.44 * GIGABYTE,
  cachedPagesBytes: 1.2 * GIGABYTE,
  coversBytes: 0.21 * GIGABYTE,
  freeBytes: 1.1 * GIGABYTE,
  totalBytes: 128 * GIGABYTE,
  isLow: true,
};

let shelf = new SectionShelf([]);

test.beforeEach(() => {
  shelf = new SectionShelf(volumes(1, 2, 3));
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    checkStorage: () => LOW,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    libraryTags: () => [{ name: "Letters", seriesCount: 1 }],
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
  },
});

function snackbar(page: Page, words: string): Locator {
  return page
    .locator("[data-sonner-toast]")
    .filter({ hasText: words })
    .locator(":scope > div");
}

async function gapAbove(bar: Locator, card: Locator): Promise<number> {
  await expect(card).toBeVisible();
  await settle(card.locator(".."));
  await settle(bar);
  const box = await boxOf(card);
  return (await boxOf(bar)).y - (box.y + box.height);
}

async function selectInTheLibrary(page: Page): Promise<Locator> {
  await page.goto("/");
  return selectASeries(page);
}

async function selectASeries(page: Page): Promise<Locator> {
  const list = page.getByRole("list", { name: "Series" });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  await selectByLongPress(page, list.getByRole("listitem").nth(1));
  const bar = page.getByRole("group", { name: "Selected series" });
  await expect(bar).toBeVisible();
  return bar;
}

/** Picks the first cover once more, on whichever page is open. */
async function pickAgain(page: Page): Promise<void> {
  const covers = page.getByRole("list", { name: /^(Series|Volumes)$/ });
  await selectByLongPress(page, covers.getByRole("listitem").first());
  await expect(
    page.getByRole("group", { name: /^Selected (series|books)$/ }),
  ).toBeVisible();
}

function finishScriptedAnimations(page: Page): Promise<void> {
  return page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.constructor === Animation) {
        animation.finish();
      }
    }
  });
}

/** The bar that picking takes the place of is still on its way off the screen at first. */
async function barsWithoutRoom(page: Page): Promise<string[]> {
  await expect(page.locator("[data-leaving-bar]")).toHaveCount(0);
  await settle(page.locator("[data-picking-bar]"));
  return page.evaluate(() => {
    const notices = document.querySelector("[data-notice-region]");
    const isPicking = document.querySelector("[data-picking-bar]") !== null;
    if (!isPicking) {
      return ["nothing is being picked"];
    }
    const reserved =
      Number.parseFloat(
        getComputedStyle(notices ?? document.body).getPropertyValue(
          "--docked-bar-toast-room",
        ),
      ) || 0;
    const bottom = window.innerHeight;
    return [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((element) => {
        if (element.closest("[data-sonner-toaster]") !== null) {
          return false;
        }
        const { position } = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return (
          (position === "fixed" || position === "sticky") &&
          box.height > 0 &&
          box.top > bottom / 2 &&
          box.top < bottom &&
          box.bottom >= bottom - 1
        );
      })
      .filter((bar) => bottom - bar.getBoundingClientRect().top > reserved + 1)
      .map(
        (bar) => bar.getAttribute("aria-label") ?? bar.tagName.toLowerCase(),
      );
  });
}

async function pickABookRow(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  const rows = page.getByRole("list", { name: "Books" }).getByRole("listitem");
  await rows.first().scrollIntoViewIfNeeded();
  await selectByLongPress(page, rows.first());
  await expect(
    page.getByRole("group", { name: "Selected books" }),
  ).toBeVisible();
}

async function pickACover(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  const covers = page.getByRole("list", { name: "Volumes" });
  await expect(covers.getByRole("listitem")).toHaveCount(3);
  await selectByLongPress(page, covers.getByRole("listitem").first());
  const bar = page.getByRole("group", { name: "Selected books" });
  await expect(bar).toBeVisible();
  return bar;
}

test.describe(
  "an Android phone's snackbar over a docked bar",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
    });

    for (const { name, scale } of TEXT_SIZES) {
      test(`sits 16px above the Library's selection bar at ${name}`, async ({
        page,
      }) => {
        await setTextScale(page, scale);

        const bar = await selectInTheLibrary(page);

        expect(await gapAbove(bar, snackbar(page, LOW_SPACE))).toBeCloseTo(
          GAP,
          0,
        );
      });

      test(`sits 16px above the series page's cover picking bar at ${name}`, async ({
        page,
      }) => {
        await setTextScale(page, scale);

        const bar = await pickACover(page);

        expect(await gapAbove(bar, snackbar(page, LOW_SPACE))).toBeCloseTo(
          GAP,
          0,
        );
      });
    }

    for (const { name, pick } of [
      { name: "the Library's covers", pick: selectInTheLibrary },
      { name: "the series page's covers", pick: pickACover },
    ]) {
      test(`leaves its place alone while ${name} are picked and let go`, async ({
        page,
      }) => {
        await holdScriptedAnimations(page);
        await pick(page);
        const card = snackbar(page, LOW_SPACE);
        await expect(card).toBeVisible();
        await finishScriptedAnimations(page);
        await settle(card.locator(".."));
        await framesPassed(page);
        const stood = (await boxOf(card)).y;

        await page
          .getByRole("button", {
            name: /^(Cancel selecting|Clear the selection)$/,
          })
          .click();
        await expect(
          page.getByRole("navigation", { name: "Main" }),
        ).toBeAttached();
        await framesPassed(page);
        const asTheTabsArrive = (await boxOf(card)).y;
        await finishScriptedAnimations(page);
        await pickAgain(page);
        await framesPassed(page);
        const asTheActionsArrive = (await boxOf(card)).y;

        expect(Math.abs(asTheTabsArrive - stood)).toBeLessThanOrEqual(1);
        expect(Math.abs(asTheActionsArrive - stood)).toBeLessThanOrEqual(1);
      });
    }

    test.describe("with two notices waiting", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          checkStorage: () => LOW,
          seriesOverview: (id) => shelf.backend().seriesOverview(id),
          seriesBooks: (id, listing, after) =>
            shelf.backend().seriesBooks(id, listing, after),
          markBooksUndoable: () => {
            throw new CommandFailure({
              code: "bookNotFound",
              message: "the picked book is gone",
            });
          },
        },
      });

      test("keeps the next notice 16px above the cover picking bar once the first is dismissed", async ({
        page,
      }) => {
        const bar = await pickACover(page);
        await bar.getByRole("button", { name: "Mark read" }).click();
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        expect(await gapAbove(bar, snackbar(page, LOW_SPACE))).toBeCloseTo(
          GAP,
          0,
        );

        await snackbar(page, LOW_SPACE)
          .getByRole("button", { name: "Dismiss" })
          .click();

        await expect
          .poll(() => gapAbove(bar, snackbar(page, MARK_FAILED)))
          .toBeCloseTo(GAP, 0);
      });
    });

    for (const { name, scale } of TEXT_SIZES) {
      test.describe(`every bar docked while picking at ${name}`, () => {
        test.beforeEach(async ({ page }) => {
          await setTextScale(page, scale);
        });

        test("reserves its room for the snackbar on the Library", async ({
          page,
        }) => {
          await selectInTheLibrary(page);

          expect(await barsWithoutRoom(page)).toEqual([]);
        });

        test("reserves its room for the snackbar on the series page's covers", async ({
          page,
        }) => {
          await pickACover(page);

          expect(await barsWithoutRoom(page)).toEqual([]);
        });

        test.describe("on a series of books in a list", () => {
          const books = new FakeShelf([
            { state: "notStarted" },
            { state: "notStarted" },
          ]);
          test.use({
            backend: {
              ...DEFAULT_BACKEND,
              seriesOverview: (id) => books.backend().seriesOverview(id),
              seriesBooks: (id, listing, after) =>
                books.backend().seriesBooks(id, listing, after),
            },
          });

          test("reserves its room for the snackbar", async ({ page }) => {
            await pickABookRow(page);

            expect(await barsWithoutRoom(page)).toEqual([]);
          });
        });
      });
    }

    for (const { name, count } of LIBRARY_LENGTHS) {
      test.describe(`with ${name}, scrolled to its end`, () => {
        const library = sampleSeries(count);
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            checkStorage: () => LOW,
            seriesLabels: () => ({
              keepsLabels: true,
              categories: [],
              tags: [],
              suggestedTags: [],
            }),
            librarySeries: () => ({ series: library, next: null }),
            librarySeriesCount: () => library.length,
          },
        });

        test("keeps the notice at least 16px above the selection bar", async ({
          page,
        }) => {
          const bar = await selectInTheLibrary(page);
          await page.evaluate(() => {
            window.scrollTo({ top: document.documentElement.scrollHeight });
            document.querySelector("main")?.scrollTo({ top: 1_000_000 });
          });
          await expect(
            page
              .getByRole("list", { name: "Series" })
              .getByRole("listitem")
              .last(),
          ).toBeInViewport();

          await expect
            .poll(() => gapAbove(bar, snackbar(page, LOW_SPACE)))
            .toBeGreaterThanOrEqual(GAP - ROUNDING);
        });
      });
    }
  },
);
