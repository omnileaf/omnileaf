import type { Locator, Page } from "@playwright/test";

import { NOTICE_WINDOW_MS } from "../../src/lib/notices/notice-window.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const RESUME_NOTICE = "omnileaf.readerHints.resumeNotice";
const FIRST = 0;
const SECOND = 1;
const PAGES = 4;
const SAVED_PAGE = 2;
const ON_SAVED_PAGE = { state: "started", page: SAVED_PAGE } as const;

const shelf = new FakeShelf([ON_SAVED_PAGE, ON_SAVED_PAGE], {}, PAGES);
const backend = shelf.backend();
const opened: string[] = [];
const restored: string[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: backend.seriesOverview,
    seriesBooks: backend.seriesBooks,
    openBook: (id) => {
      opened.push(id);
      return {
        ...readerBook(
          { reading: ON_SAVED_PAGE, startPage: SAVED_PAGE - 1 },
          PAGES,
        ),
        generation: opened.length,
        id,
        title: shelf.titleOf(id === shelf.idOf(FIRST) ? FIRST : SECOND),
        series: SERIES_ID,
        seriesTitle: SERIES_TITLE,
      };
    },
    readingRestored: (id) => {
      restored.push(id);
      return null;
    },
  } satisfies FakeBackend,
});

/** Keeps every notice up, as a pointer resting on it does, so none goes by itself while a test looks. */
async function keepNotices(page: Page): Promise<void> {
  await page.addInitScript((windowMs) => {
    const start = window.setTimeout.bind(window);
    Object.assign(window, {
      setTimeout: (run: () => void, ms?: number, ...rest: unknown[]) =>
        ms === windowMs ? 0 : start(run, ms, ...rest),
    });
  }, NOTICE_WINDOW_MS);
}

function whereItOpened(page: Page): Locator {
  return page.getByText(`Back on page ${String(SAVED_PAGE)} of`);
}

async function openBook(page: Page, index: number): Promise<void> {
  await page
    .getByRole("link", { name: new RegExp(`^${shelf.titleOf(index)}`) })
    .click();
  await expect(
    page.getByRole("img", { name: `Page ${String(SAVED_PAGE)}`, exact: true }),
  ).toBeVisible();
}

test.describe("where a book opened", { tag: "@native" }, () => {
  test.beforeEach(async ({ page }) => {
    opened.length = 0;
    restored.length = 0;
    await page.addInitScript((key) => {
      localStorage.setItem(key, "on");
    }, RESUME_NOTICE);
    await keepNotices(page);
    await servePages(page);
    await page.goto(`/series/${SERIES_ID}`);
  });

  test("is said once for each book, and goes when that book is left", async ({
    page,
    platform,
  }) => {
    const said = platform === "android" ? 0 : 1;

    await openBook(page, FIRST);
    await expect(whereItOpened(page)).toHaveCount(said);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    await expect(whereItOpened(page)).toHaveCount(0);

    await openBook(page, SECOND);
    await expect(whereItOpened(page)).toHaveCount(said);
    const inOrder = [shelf.idOf(FIRST), shelf.idOf(SECOND)];
    expect(opened).toEqual(inOrder);
    expect(restored).toEqual(inOrder);
  });
});
