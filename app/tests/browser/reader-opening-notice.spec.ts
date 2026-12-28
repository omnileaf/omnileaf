import type { Locator, Page } from "@playwright/test";

import { NOTICE_WINDOW_MS } from "../../src/lib/notices/notice-window.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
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

function bookLink(page: Page, index: number): Locator {
  return page.getByRole("link", {
    name: new RegExp(`^${shelf.titleOf(index)}`),
  });
}

async function openBook(
  page: Page,
  index: number,
  press = (link: Locator) => link.click(),
): Promise<void> {
  await press(bookLink(page, index));
  await expect(
    page.getByRole("img", { name: `Page ${String(SAVED_PAGE)}`, exact: true }),
  ).toBeVisible();
}

async function openSeries(page: Page): Promise<void> {
  opened.length = 0;
  restored.length = 0;
  await page.addInitScript((key) => {
    localStorage.setItem(key, "on");
  }, RESUME_NOTICE);
  await servePages(page);
  await page.goto(`/series/${SERIES_ID}`);
}

test(
  "goes by itself though the mouse rests where it came up",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform === "android", "an Android reader says nothing here");
    await page.clock.install();
    await openSeries(page);
    await openBook(page, FIRST);
    await expect(whereItOpened(page)).toBeVisible();
    await settle(page.getByRole("region", { name: /^Notifications/u }));
    const { x, y, width, height } = await boxOf(whereItOpened(page));
    await page.goBack();
    await expect(whereItOpened(page)).toHaveCount(0);
    await expect(bookLink(page, SECOND)).toBeVisible();
    const rest = () => page.mouse.move(x + width / 2, y + height / 2);
    await rest();
    await openBook(page, SECOND, (link) => link.press("Enter"));
    await expect
      .poll(async () => {
        await rest();
        return whereItOpened(page).evaluate((said) => said.matches(":hover"));
      })
      .toBe(true);
    await framesPassed(page);

    await page.clock.fastForward(NOTICE_WINDOW_MS);

    await expect(whereItOpened(page)).toHaveCount(0);
  },
);

test(
  "goes by itself though the first the page hears of the mouse is that it rests there",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform === "android", "an Android reader says nothing here");
    await page.clock.install();
    await openSeries(page);
    await openBook(page, FIRST, (link) => link.press("Enter"));
    await expect(whereItOpened(page)).toBeVisible();
    await settle(page.getByRole("region", { name: /^Notifications/u }));
    const { x, y, width, height } = await boxOf(whereItOpened(page));

    await page.mouse.move(x + width / 2, y + height / 2);
    await framesPassed(page);
    await page.clock.fastForward(NOTICE_WINDOW_MS);

    await expect(whereItOpened(page)).toHaveCount(0);
  },
);

test.describe("where a book opened", { tag: "@native" }, () => {
  test.beforeEach(async ({ page }) => {
    await keepNotices(page);
    await openSeries(page);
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
