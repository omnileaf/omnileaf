import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import {
  ANDROID_EFFECTS_MS,
  easingOf,
  forgetPlayedMotions,
  notePlayedMotions,
  playedMotions,
  REDUCED_FADE_MS,
} from "./played-motion.ts";
import { readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const READING_NOTED = "series-reading-noted";
const PAGES = 9;
const READING = 1;
const START_PAGE = 3;

let shelf = new FakeShelf([]);
let pageSaved = START_PAGE;

function started(page: number) {
  return { state: "started", page } as const;
}

function shelfReadTo(page: number): FakeShelf {
  return new FakeShelf(
    [{ state: "read" }, started(page), { state: "notStarted" }],
    {},
    PAGES,
  );
}

function save(_: string, index: number): null {
  if (index + 1 !== pageSaved) {
    pageSaved = index + 1;
    shelf = shelfReadTo(pageSaved);
  }
  return null;
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooks: (ids, mark) => shelf.backend().markBooks(ids, mark),
    markBooksUndoable: (ids, mark) =>
      shelf.backend().markBooksUndoable(ids, mark),
    undoLibraryChange: (id) => shelf.backend().undoLibraryChange(id),
    openBook: (id) => ({
      ...readerBook(
        { reading: started(pageSaved), startPage: pageSaved - 1 },
        PAGES,
      ),
      id,
      title: shelf.titleOf(READING),
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
    pageShown: save,
  } satisfies FakeBackend,
});

function row(page: Page, index: number): Locator {
  return page.locator('a[data-slot="item"]', {
    hasText: shelf.titleOf(index),
  });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(row(page, 0)).toBeVisible();
}

async function markRead(page: Page, index: number): Promise<void> {
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(index)}` })
    .click();
  await page
    .getByRole("dialog", { name: shelf.titleOf(index) })
    .getByRole("button", { name: "Mark read" })
    .click();
}

async function openBook(page: Page): Promise<void> {
  await row(page, READING).click();
  await expect(
    page.getByRole("img", { name: `Page ${String(pageSaved)}`, exact: true }),
  ).toBeVisible();
}

async function readOneBook(page: Page, turns: number): Promise<void> {
  await openBook(page);
  for (let turn = 0; turn < turns; turn += 1) {
    const next = pageSaved + 1;
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("img", { name: `Page ${String(next)}`, exact: true }),
    ).toBeVisible();
    await expect.poll(() => pageSaved).toBe(next);
  }
  await page.goBack();
  await expect(row(page, READING)).toBeVisible();
}

test.describe(
  "a book's reading changing on an Android phone's Series page",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android phones' motion");
      pageSaved = START_PAGE;
      shelf = shelfReadTo(START_PAGE);
      await servePages(page);
    });

    test("fades the new state in with one book marked, on the effects spring", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await markRead(page, READING);

      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toEqual([
          {
            id: READING_NOTED,
            ms: ANDROID_EFFECTS_MS,
            easing: await easingOf(page, "effects"),
            from: { opacity: "0" },
            to: { opacity: "1" },
          },
        ]);
      await expect(row(page, READING)).toContainText("Read ·");
    });

    test("fades it in over the short reduced fade", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await notePlayedMotions(page);
      await openSeries(page);
      await markRead(page, READING);
      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toEqual([
          expect.objectContaining({ ms: REDUCED_FADE_MS, easing: "ease-out" }),
        ]);
    });

    test("changes the state at once with Navigation off", async ({ page }) => {
      await page.addInitScript((key) => {
        localStorage.setItem(key, "navigation");
      }, ANIMATIONS_PREFERENCE_KEY);
      await notePlayedMotions(page);
      await openSeries(page);
      await markRead(page, READING);
      await expect(row(page, READING)).toContainText("Read ·");
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("plays nothing in the rows when several books are marked together", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await page
        .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
        .click();
      await page.getByRole("menuitem", { name: "Mark as read" }).click();
      await expect(row(page, READING)).toContainText("Read ·");
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("notes the page reached once on coming back from reading", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await forgetPlayedMotions(page);
      await readOneBook(page, 2);

      await expect
        .poll(() => playedMotions(page, READING_NOTED))
        .toHaveLength(2);
      await expect(row(page, READING)).toContainText("Page 5 of 9");
      await framesPassed(page);
      const played = await playedMotions(page, READING_NOTED);
      expect(played).toHaveLength(2);
      expect(played.every(({ ms }) => ms === ANDROID_EFFECTS_MS)).toBe(true);
    });

    test("notes nothing on coming back from a book left on its page", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await readOneBook(page, 0);
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });

    test("notes nothing read while the progress was locked", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openSeries(page);
      await openBook(page);
      const reveal = page.getByRole("button", {
        name: "Show the controls",
        exact: true,
      });
      if (await reveal.isVisible()) {
        await page.keyboard.press("m");
      }
      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Reading settings" })
        .getByRole("switch", { name: "Lock progress" })
        .click();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("dialog", { name: "Reading settings" }),
      ).toHaveCount(0);
      await page.keyboard.press("ArrowRight");
      await expect(
        page.getByRole("img", { name: "Page 4", exact: true }),
      ).toBeVisible();
      await page.goBack();
      await expect(row(page, READING)).toContainText("Page 3 of 9");
      await framesPassed(page);
      expect(await playedMotions(page, READING_NOTED)).toEqual([]);
    });
  },
);
