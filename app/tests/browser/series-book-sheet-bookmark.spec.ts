import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const NOT_STARTED = { state: "notStarted" } as const;
const BOOKMARKED_BOOK = 1;
const PLAIN_BOOK = 0;
const SECOND_BOOKMARKED_BOOK = 2;
const BOOKMARKED_PAGES = [0, 4, 9];

let shelf = new FakeShelf([]);

test.beforeEach(() => {
  shelf = new FakeShelf([NOT_STARTED, NOT_STARTED, NOT_STARTED]);
  shelf.bookmark(BOOKMARKED_BOOK);
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    bookmarkPages: (book, pages, isBookmarked) =>
      shelf.backend().bookmarkPages(book, pages, isBookmarked),
    undoLibraryChange: (id) => shelf.backend().undoLibraryChange(id),
    clearBookmarksUndoable: (books) =>
      shelf.backend().clearBookmarksUndoable(books),
  },
});

function notice(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: /^Notifications/ })
    .getByRole("listitem")
    .filter({ hasText: text });
}

function undo(within: Page | Locator): Locator {
  return within.getByRole("button", { name: "Undo" });
}

async function removeBookmarkOf(page: Page, index: number): Promise<void> {
  const sheet = await openSheetOf(page, index);
  await sheet.getByRole("button", { name: "Remove bookmark" }).tap();
  await expect(sheet).toBeHidden();
}

async function openSheetOf(page: Page, index: number): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(index)}` })
    .click();
  const sheet = page.getByRole("dialog", { name: shelf.titleOf(index) });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe(
  "bookmarking a book from its sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's bottom sheet");
    });

    test("lists Bookmark between Mark and Select", async ({ page }) => {
      const sheet = await openSheetOf(page, PLAIN_BOOK);

      await expect(sheet.locator("button:not([data-sheet-handle])")).toHaveText(
        [
          /^\s*Mark read$/,
          /^\s*Bookmark$/,
          /^\s*Select$/,
          /^\s*Show the file$/,
          /^\s*Delete$/,
        ],
      );
    });

    test("bookmarks that book and closes the sheet", async ({ page }) => {
      const sheet = await openSheetOf(page, PLAIN_BOOK);

      await sheet.getByRole("button", { name: "Bookmark" }).click();

      await expect(sheet).toBeHidden();
      expect(shelf.bookmarked).toEqual([
        { book: shelf.idOf(PLAIN_BOOK), pages: [0], isBookmarked: true },
      ]);
      await expect(
        page
          .getByRole("list", { name: "Books" })
          .getByRole("listitem")
          .nth(PLAIN_BOOK)
          .getByRole("img", { name: "Bookmarked" }),
      ).toBeVisible();
    });

    test("offers Remove bookmark instead of Bookmark on a bookmarked book", async ({
      page,
    }) => {
      const sheet = await openSheetOf(page, BOOKMARKED_BOOK);

      await expect(
        sheet.getByRole("button", { name: "Remove bookmark" }),
      ).toBeVisible();
      await expect(
        sheet.getByRole("button", { name: "Bookmark", exact: true }),
      ).toHaveCount(0);
    });

    test("removes the bookmarks of that book when asked", async ({ page }) => {
      const sheet = await openSheetOf(page, BOOKMARKED_BOOK);

      await sheet.getByRole("button", { name: "Remove bookmark" }).click();

      await expect(sheet).toBeHidden();
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
      expect(shelf.bookmarked).toEqual([]);
      await expect(
        page
          .getByRole("list", { name: "Books" })
          .getByRole("listitem")
          .nth(BOOKMARKED_BOOK)
          .getByRole("img", { name: "Bookmarked" }),
      ).toBeHidden();
    });

    test("offers Undo, which puts back every page the book had bookmarked", async ({
      page,
    }) => {
      shelf.bookmarkPagesOf(BOOKMARKED_BOOK, BOOKMARKED_PAGES);
      const book = shelf.idOf(BOOKMARKED_BOOK);
      shelf.noteOn(book, 4, "Remember this panel 🌱");
      await removeBookmarkOf(page, BOOKMARKED_BOOK);
      await expect(
        notice(page, `Bookmark removed from ${shelf.titleOf(BOOKMARKED_BOOK)}`),
      ).toBeVisible();

      await undo(page).tap();

      await expect(undo(page)).toHaveCount(0);
      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual(BOOKMARKED_PAGES);
      expect(await shelf.backend().bookmarkNote(book, 4)).toBe(
        "Remember this panel 🌱",
      );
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

      await removeBookmarkOf(page, BOOKMARKED_BOOK);

      await expect(
        notice(page, `Bookmark removed from ${shelf.titleOf(BOOKMARKED_BOOK)}`),
      ).toBeVisible();
      await expect(undo(page)).toHaveCount(0);
      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([]);
    });

    test("puts back only the bookmark removed last when Undo follows a second removal", async ({
      page,
    }) => {
      shelf.bookmark(SECOND_BOOKMARKED_BOOK);
      await removeBookmarkOf(page, BOOKMARKED_BOOK);
      await removeBookmarkOf(page, SECOND_BOOKMARKED_BOOK);
      const second = notice(
        page,
        `Bookmark removed from ${shelf.titleOf(SECOND_BOOKMARKED_BOOK)}`,
      );
      await expect(second).toBeVisible();

      await undo(second).tap();

      await expect(undo(page)).toHaveCount(0);
      await expect
        .poll(() => [
          shelf.bookmarkedPagesOf(BOOKMARKED_BOOK),
          shelf.bookmarkedPagesOf(SECOND_BOOKMARKED_BOOK),
        ])
        .toEqual([[], [0]]);
    });
  },
);

test.describe("the book sheet on Linux in a narrow window", () => {
  test.use({ platform: "linux", viewport: { width: 390, height: 844 } });

  test("does not list Bookmark", async ({ page }) => {
    const sheet = await openSheetOf(page, PLAIN_BOOK);

    await expect(sheet.getByRole("button", { name: "Select" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /bookmark/i })).toHaveCount(
      0,
    );
  });
});
