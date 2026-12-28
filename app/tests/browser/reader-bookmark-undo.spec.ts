import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  tapForTheControls,
  withBookmarkReceipts,
} from "./reader-book.ts";

const kept = new Set<number>();

function keepingBookmarks(pages: readonly number[]): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND),
    openBook: () => ({
      ...readerBook(NOT_STARTED),
      bookmarkedPages: [...pages],
    }),
    bookmarkPages: (_book, changed, isBookmarked) => {
      for (const page of changed) {
        if (isBookmarked) {
          kept.add(page);
        } else {
          kept.delete(page);
        }
      }
      return null;
    },
  };
}

function keptPages(): number[] {
  return [...kept].toSorted((one, other) => one - other);
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function removeBookmark(page: Page): Locator {
  return page
    .locator("main > header")
    .getByRole("button", { name: "Bookmark this page", pressed: true });
}

function notice(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: /^Notifications/ })
    .getByRole("listitem")
    .filter({ hasText: text });
}

function undo(within: Page | Locator): Locator {
  return within.getByRole("button", { name: "Undo" });
}

test.describe(
  "removing a bookmark in the reader on a phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: withBookmarkReceipts(keepingBookmarks([0, 1])),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform === undefined, "a phone's reader");
      kept.clear();
      kept.add(0);
      kept.add(1);
    });

    test("offers Undo, which puts the bookmark back", async ({ page }) => {
      await openBook(page);
      await pressControl(removeBookmark(page), "tap");
      await expect(notice(page, "Bookmark on page 1 removed")).toBeVisible();

      await undo(page).tap();

      await expect(undo(page)).toHaveCount(0);
      await expect.poll(keptPages).toEqual([0, 1]);
    });

    test("says it removed the bookmark without Undo once Undo is turned off", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.undo",
          JSON.stringify({
            isOffered: false,
            windowSeconds: 10,
            holdsWhileHoveredOrFocused: true,
          }),
        );
      });
      await openBook(page);

      await pressControl(removeBookmark(page), "tap");

      await expect(notice(page, "Bookmark on page 1 removed")).toBeVisible();
      await expect(undo(page)).toHaveCount(0);
      await expect.poll(keptPages).toEqual([1]);
    });

    test("puts back only the bookmark removed last when Undo follows a second removal", async ({
      page,
    }) => {
      await openBook(page);
      await pressControl(removeBookmark(page), "tap");
      await page.keyboard.press("ArrowRight");
      await tapForTheControls(page);
      await pressControl(removeBookmark(page), "tap");
      const second = notice(page, "Bookmark on page 2 removed");
      await expect(second).toBeVisible();

      await undo(second).tap();

      await expect(undo(page)).toHaveCount(0);
      await expect.poll(keptPages).toEqual([1]);
    });
  },
);
