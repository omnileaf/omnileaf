import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  LOADING_A_PAGE,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  readerBook,
  servePages,
} from "./reader-book.ts";

const FINISHED = `${BOOK_TITLE} finished`;
const SERIES_PAGE = new RegExp(`/series/${BOOK_SERIES_ID}$`);
const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);
const BOOK_LOADING = "[data-book-loading]";

interface CoreAsked {
  readied: [string, string][];
  dropped: string[];
}

let asked: CoreAsked = { readied: [], dropped: [] };
let readiesTheNextBook = true;
let releaseTheNextBook = (): void => undefined;

test.beforeEach(() => {
  asked = { readied: [], dropped: [] };
  readiesTheNextBook = true;
  releaseTheNextBook = () => undefined;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    readyBook: (id, crop) => {
      asked.readied.push([id, crop]);
      return null;
    },
    dropReadyBook: (id) => {
      asked.dropped.push(id);
    },
    openBook: async (id) => {
      const isUnreadyNextBook =
        id === NEXT_BOOK.id &&
        !(readiesTheNextBook && asked.readied.some(([book]) => book === id));
      if (isUnreadyNextBook) {
        await new Promise<void>((released) => {
          releaseTheNextBook = released;
        });
      }
      return { ...readerBook(NOT_STARTED), id };
    },
  },
});

async function noteLoadingNotices(page: Page): Promise<void> {
  await page.addInitScript(
    ({ pattern, placeholder }) => {
      const loading = new RegExp(pattern);
      const seen: string[] = [];
      Object.assign(window, { loadingNoticesSeen: seen });
      const lookEachFrame = (): void => {
        for (const element of document.querySelectorAll(`${placeholder} p`)) {
          const text = element.textContent.trim();
          if (loading.test(text) && element.checkVisibility()) {
            seen.push(text);
          }
        }
        requestAnimationFrame(lookEachFrame);
      };
      requestAnimationFrame(lookEachFrame);
    },
    { pattern: LOADING_A_PAGE.source, placeholder: BOOK_LOADING },
  );
}

function loadingNoticesSeen(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      (window as unknown as { loadingNoticesSeen: string[] })
        .loadingNoticesSeen,
  );
}

function shownPage(page: Page, number: number) {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

async function openTheBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(shownPage(page, 1)).toBeVisible();
}

async function turnToUpNext(page: Page): Promise<void> {
  await page.keyboard.press("End");
  await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("heading", { level: 2, name: FINISHED }),
  ).toBeVisible();
}

test.describe("readying the next book", { tag: "@native" }, () => {
  test("asks the core to ready the next book once, as Up next comes near", async ({
    page,
  }) => {
    await openTheBook(page);
    const readiedOnTheFirstPage = asked.readied.length;

    await turnToUpNext(page);
    await page.keyboard.press("ArrowLeft");
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
    await page.keyboard.press("ArrowRight");

    await expect.poll(() => asked.readied).toEqual([[NEXT_BOOK.id, "whole"]]);
    expect(readiedOnTheFirstPage).toBe(0);
  });

  test("drops the ready next book when the reader is left", async ({
    page,
  }) => {
    await openTheBook(page);
    await turnToUpNext(page);

    await page
      .getByRole("main")
      .getByRole("link", { name: "Back to the series" })
      .first()
      .click();

    await expect(page).toHaveURL(SERIES_PAGE);
    await expect.poll(() => asked.dropped).toEqual([NEXT_BOOK.id]);
  });

  test("opens the next book with no loading notice for it when the core had it ready", async ({
    page,
  }) => {
    await noteLoadingNotices(page);
    await openTheBook(page);
    await turnToUpNext(page);

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    expect(await loadingNoticesSeen(page)).toEqual([]);
  });

  test("says the next book is loading when the core could not ready it", async ({
    page,
  }) => {
    readiesTheNextBook = false;
    await openTheBook(page);
    await turnToUpNext(page);

    await page.keyboard.press("ArrowRight");

    await expect(
      page.locator(BOOK_LOADING).getByText("Loading page 1", { exact: true }),
    ).toBeVisible();
    releaseTheNextBook();
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
  });
});
