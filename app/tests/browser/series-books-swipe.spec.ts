import type { CDPSession, Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const NOT_STARTED = { state: "notStarted" } as const;
const PLAIN_BOOK = 0;
const BOOKMARKED_BOOK = 1;
const FINGER_ID = 3;
const FINGER_STEPS = 8;
const FULL_SWIPE = 0.75;
const SHORT_SWIPE = 0.25;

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
    markBooks: (books, mark) => shelf.backend().markBooks(books, mark),
    bookmarkPages: (book, pages, isBookmarked) =>
      shelf.backend().bookmarkPages(book, pages, isBookmarked),
    clearBookmarks: (books) => shelf.backend().clearBookmarks(books),
  },
});

function bookRow(page: Page, index: number): Locator {
  return page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .nth(index);
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await bookRow(page, 0).scrollIntoViewIfNeeded();
  await expect(bookRow(page, 0)).toBeVisible();
}

async function touch(
  session: CDPSession,
  type: "touchStart" | "touchMove",
  at: { x: number; y: number },
): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: [{ id: FINGER_ID, ...at }],
  });
}

async function dragLeft(
  page: Page,
  index: number,
  share: number,
): Promise<CDPSession> {
  const session = await page.context().newCDPSession(page);
  const link = bookRow(page, index).getByRole("link");
  await link.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  const box = await boxOf(link);
  const start = { x: box.x + box.width * 0.9, y: box.y + box.height / 2 };
  await touch(session, "touchStart", start);
  for (let step = 1; step <= FINGER_STEPS; step += 1) {
    await touch(session, "touchMove", {
      x: start.x - (box.width * share * step) / FINGER_STEPS,
      y: start.y,
    });
  }
  return session;
}

async function lift(session: CDPSession): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function swipeLeft(page: Page, index: number): Promise<void> {
  await lift(await dragLeft(page, index, FULL_SWIPE));
}

test.describe(
  "swiping a book left on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's swipe to bookmark");
    });

    test("bookmarks the book", async ({ page }) => {
      await openSeries(page);

      await swipeLeft(page, PLAIN_BOOK);

      await expect(
        bookRow(page, PLAIN_BOOK).getByRole("img", { name: "Bookmarked" }),
      ).toBeVisible();
      expect(shelf.bookmarked).toEqual([
        { book: shelf.idOf(PLAIN_BOOK), pages: [0], isBookmarked: true },
      ]);
      expect(shelf.marked).toEqual([]);
    });

    test("takes the bookmark off a bookmarked book", async ({ page }) => {
      await openSeries(page);

      await swipeLeft(page, BOOKMARKED_BOOK);

      await expect(
        bookRow(page, BOOKMARKED_BOOK).getByRole("img", { name: "Bookmarked" }),
      ).toBeHidden();
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
    });

    test("leaves Bookmark on the accent behind a row swiped open a little", async ({
      page,
    }) => {
      await openSeries(page);

      await lift(await dragLeft(page, PLAIN_BOOK, SHORT_SWIPE));

      const action = bookRow(page, PLAIN_BOOK).getByRole("button", {
        name: "Bookmark",
        exact: true,
      });
      await expect(action).toBeVisible();
      await expect(action.locator("xpath=..")).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-accent"),
      );
    });

    test("does nothing once Nothing is chosen for it", async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.swipeTowardStart", "nothing");
      });
      await openSeries(page);

      await swipeLeft(page, PLAIN_BOOK);

      await expect(
        bookRow(page, PLAIN_BOOK).getByRole("button", { name: "Bookmark" }),
      ).toHaveCount(0);
      expect(shelf.bookmarked).toEqual([]);
    });
  },
);
