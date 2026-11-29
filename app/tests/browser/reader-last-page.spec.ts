import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const PAIRED_BOOK_PAGES = 5;
const PAIRED_LAST_PAGE = PAIRED_BOOK_PAGES - 1;
const STRIP_PAGES = 12;
const STRIP_LAST_PAGE = STRIP_PAGES - 1;
const TALL_STRIP_PAGE = { width: 800, height: 2400 } as const;
const SHORT_STRIP_PAGE = { width: 800, height: 200 } as const;

const shown: number[] = [];

function hearingShownPages(openBook: FakeBackend["openBook"]): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND),
    openBook,
    pageShown: (_id, page) => {
      shown.push(page);
      return null;
    },
  };
}

test.beforeEach(() => {
  shown.length = 0;
});

test.describe("two pages at a time, ending on a pair", () => {
  test.use({
    backend: hearingShownPages(() =>
      readerBook(NOT_STARTED, PAIRED_BOOK_PAGES),
    ),
  });

  async function openTwoUp(page: Page): Promise<void> {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ layout: "two" }),
      );
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
  }

  test("tells the core the last page once the pair holding it is shown", async ({
    page,
  }) => {
    await openTwoUp(page);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAIRED_BOOK_PAGES)}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect.poll(() => shown.at(-1)).toBe(PAIRED_LAST_PAGE);
  });
});

test.describe("a long strip ending on a short page", () => {
  test.use({
    backend: hearingShownPages(() => {
      const book = readerBook(NOT_STARTED, STRIP_PAGES);
      return {
        ...book,
        pages: book.pages.map((page, index) => ({
          ...page,
          size: index === STRIP_LAST_PAGE ? SHORT_STRIP_PAGE : TALL_STRIP_PAGE,
        })),
      };
    }),
  });

  test("tells the core the last page once the strip is scrolled to its end", async ({
    page,
  }) => {
    await markStripSeen(page, {
      [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const strip = page.locator("[data-strip]");
    await expect(strip).toBeVisible();

    await strip.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });

    await expect.poll(() => shown.at(-1)).toBe(STRIP_LAST_PAGE);
  });
});
