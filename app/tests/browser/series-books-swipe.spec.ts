import type { CDPSession, Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  setTextScale,
  settle,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";
import { SCREENSHOT_MODE_SHORTCUT } from "./screenshot-mode-names.ts";
import { POINTER_TOUCH } from "./touch-finger.ts";

const NOTICE_WINDOW_MS = 5_000;
const NOT_STARTED = { state: "notStarted" } as const;
const PLAIN_BOOK = 0;
const BOOKMARKED_BOOK = 1;
const FINGER_ID = 3;
const FINGER_STEPS = 8;
const FULL_SWIPE = 0.75;
const SHORT_SWIPE = 0.25;
const OTHER_PAGES = [37, 120] as const;
const RESTING_INSET_PX = 24;
const READ_BOOK = 2;
const RAISED_TEXT_SCALE = 1.5;
const NARROW_SHORT_SWIPE = 0.4;
const ACTION_ICON_PX = 24;
const SHORT_ICON_SCALE = 0.85;

let shelf = new FakeShelf([]);
let failsBookmarks = false;
let areNumbered = false;
let markDelivered: Promise<void>;

test.beforeEach(() => {
  shelf = new FakeShelf([NOT_STARTED, NOT_STARTED, NOT_STARTED]);
  shelf.bookmark(BOOKMARKED_BOOK);
  failsBookmarks = false;
  areNumbered = false;
  markDelivered = Promise.resolve();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: async (id, listing, after) => {
      const page = await shelf.backend().seriesBooks(id, listing, after);
      return areNumbered
        ? {
            ...page,
            books: page.books.map((book) => ({
              ...book,
              kind: "chapter",
              numbers: { first: book.position, last: book.position },
            })),
          }
        : page;
    },
    markBooks: (books, mark) => shelf.backend().markBooks(books, mark),
    markBooksUndoable: async (books, mark) => {
      const marked = await shelf.backend().markBooksUndoable(books, mark);
      await markDelivered;
      return marked;
    },
    undoLibraryChange: (id) => shelf.backend().undoLibraryChange(id),
    bookmarkPages: (book, pages, isBookmarked) => {
      if (failsBookmarks) {
        throw new CommandFailure({
          code: "bookmarksNotKept",
          message: "the bookmark could not be kept",
        });
      }
      return shelf.backend().bookmarkPages(book, pages, isBookmarked);
    },
    addBookmarksUndoable: (bookmarks) => {
      if (failsBookmarks) {
        throw new CommandFailure({
          code: "bookmarksNotKept",
          message: "the bookmark could not be kept",
        });
      }
      return shelf.backend().addBookmarksUndoable(bookmarks);
    },
    undoBookmarkAddition: (id) => {
      if (failsBookmarks) {
        throw new CommandFailure({
          code: "bookmarksNotKept",
          message: "the bookmark could not be removed",
        });
      }
      return shelf.backend().undoBookmarkAddition(id);
    },
    clearBookmarksUndoable: (books) =>
      shelf.backend().clearBookmarksUndoable(books),
  },
});

function bookRow(page: Page, index: number): Locator {
  return page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .nth(index);
}

function bookmarkedMark(page: Page, index: number): Locator {
  return bookRow(page, index).getByRole("img", { name: "Bookmarked" });
}

function notice(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: /^Notifications/ })
    .getByRole("listitem")
    .filter({ hasText: text });
}

function undo(page: Page): Locator {
  return page.getByRole("button", { name: "Undo" });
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

async function drag(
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
  const startX = share < 0 ? box.x + box.width * 0.9 : box.x + box.width * 0.1;
  const start = { x: startX, y: box.y + box.height / 2 };
  await touch(session, "touchStart", start);
  for (let step = 1; step <= FINGER_STEPS; step += 1) {
    await touch(session, "touchMove", {
      x: start.x + (box.width * share * step) / FINGER_STEPS,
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

async function labelBoxOf(
  action: Locator,
  label: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
  return action.evaluate((shown, words) => {
    const walker = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT);
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      if (node.textContent?.trim() === words) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x, y, width, height };
      }
    }
    throw new Error(`no ${words} in the action`);
  }, label);
}

async function restingInsetsOf(
  page: Page,
  index: number,
  label: string,
): Promise<{ icon: boolean; words: boolean }> {
  const row = bookRow(page, index);
  const action = row.getByRole("button", { name: label, exact: true });
  const icon = await boxOf(action.locator("svg, [data-icon]"));
  const words = await labelBoxOf(action, label);
  const swiped = await boxOf(row.locator("[data-swiped]"));
  const holder = await boxOf(row);
  const isTowardEnd = swiped.x > holder.x;
  const insets = isTowardEnd
    ? {
        icon: icon.x - holder.x,
        words: swiped.x - (words.x + words.width),
      }
    : {
        icon: icon.x - (swiped.x + swiped.width),
        words: holder.x + holder.width - (words.x + words.width),
      };
  const isBoardInset = (inset: number) =>
    Math.abs(inset - RESTING_INSET_PX) <= 1;
  return { icon: isBoardInset(insets.icon), words: isBoardInset(insets.words) };
}

async function restingContentOutsideStrip(
  page: Page,
  index: number,
  label: string,
): Promise<number> {
  const row = bookRow(page, index);
  const action = row.getByRole("button", { name: label, exact: true });
  const content = await action.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, top, bottom };
  });
  const swiped = await boxOf(row.locator("[data-swiped]"));
  const holder = await boxOf(row);
  const stripStart = swiped.x > holder.x ? holder.x : swiped.x + swiped.width;
  const stripEnd = swiped.x > holder.x ? swiped.x : holder.x + holder.width;
  return Math.max(
    stripStart - content.left,
    content.right - stripEnd,
    holder.y - content.top,
    content.bottom - (holder.y + holder.height),
  );
}

async function swipeLeft(page: Page, index: number): Promise<void> {
  await lift(await drag(page, index, -FULL_SWIPE));
}

async function swipeRight(page: Page, index: number): Promise<void> {
  await lift(await drag(page, index, FULL_SWIPE));
}

test.describe(
  "swiping a book left on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's swipe to bookmark");
    });

    test("bookmarks the book's first page and says so", async ({ page }) => {
      await openSeries(page);

      await swipeLeft(page, PLAIN_BOOK);

      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeVisible();
      expect(shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);
      const said = notice(page, `Bookmarked ${shelf.titleOf(PLAIN_BOOK)}`);
      await expect(said).toBeVisible();
      await expect(said).toHaveAttribute("aria-live", "polite");
      expect(shelf.marked).toEqual([]);
    });

    test("takes the book's bookmarks off in one write and says so", async ({
      page,
    }) => {
      await openSeries(page);

      await swipeLeft(page, BOOKMARKED_BOOK);

      await expect(bookmarkedMark(page, BOOKMARKED_BOOK)).toBeHidden();
      expect(shelf.bookmarkedPagesOf(BOOKMARKED_BOOK)).toEqual([]);
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
      await expect(
        notice(page, `Bookmark removed from ${shelf.titleOf(BOOKMARKED_BOOK)}`),
      ).toBeVisible();
    });

    test("offers Remove bookmark for a book bookmarked only on later pages, and puts every page back with Undo", async ({
      page,
    }) => {
      shelf.bookmarkPagesOf(PLAIN_BOOK, OTHER_PAGES);
      await openSeries(page);
      await lift(await drag(page, PLAIN_BOOK, -SHORT_SWIPE));

      await bookRow(page, PLAIN_BOOK)
        .getByRole("button", { name: "Remove bookmark" })
        .click();

      await expect.poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([]);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeHidden();
      await undo(page).click();
      await expect
        .poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK))
        .toEqual([...OTHER_PAGES]);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeVisible();
    });

    test("takes the bookmark it put there back off with Undo after bookmarking", async ({
      page,
    }) => {
      await openSeries(page);
      await swipeLeft(page, PLAIN_BOOK);
      await expect.poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);

      await undo(page).click();

      await expect.poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([]);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeHidden();
    });

    test("keeps later bookmarks when undoing a swipe that bookmarked the first page", async ({
      page,
    }) => {
      await openSeries(page);
      await swipeLeft(page, PLAIN_BOOK);
      await expect.poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);
      shelf.bookmarkPagesOf(PLAIN_BOOK, OTHER_PAGES);

      await undo(page).click();

      await expect
        .poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK))
        .toEqual([...OTHER_PAGES]);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeVisible();
    });

    test("keeps an external note when undoing a swipe addition", async ({
      page,
    }) => {
      await openSeries(page);
      await swipeLeft(page, PLAIN_BOOK);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeVisible();
      shelf.noteOn(
        shelf.idOf(PLAIN_BOOK),
        0,
        "Private note from another window",
      );

      await undo(page).click();
      await expect(
        notice(page, "This change can no longer be undone."),
      ).toBeVisible();
      expect(shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);
    });

    test("warns when undoing the first-page bookmark fails", async ({
      page,
    }) => {
      await openSeries(page);
      await swipeLeft(page, PLAIN_BOOK);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeVisible();
      failsBookmarks = true;

      await undo(page).click();

      await expect(notice(page, "Couldn’t undo. Try again.")).toBeVisible();
      expect(shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);
    });

    test("puts the bookmark back with Undo after taking it off", async ({
      page,
    }) => {
      await openSeries(page);
      await swipeLeft(page, BOOKMARKED_BOOK);

      await undo(page).click();

      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([0]);
      await expect(bookmarkedMark(page, BOOKMARKED_BOOK)).toBeVisible();
    });

    test("warns, and offers no Undo, when the bookmark can't be kept", async ({
      page,
    }) => {
      failsBookmarks = true;
      await openSeries(page);

      await swipeLeft(page, PLAIN_BOOK);

      await expect(notice(page, "Couldn’t keep the bookmark")).toBeVisible();
      await expect(undo(page)).toHaveCount(0);
      expect(shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([]);
      await expect(bookmarkedMark(page, PLAIN_BOOK)).toBeHidden();
    });

    test("says it bookmarked the book without Undo once Undo is turned off", async ({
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
      await openSeries(page);

      await swipeLeft(page, PLAIN_BOOK);

      await expect(
        notice(page, `Bookmarked ${shelf.titleOf(PLAIN_BOOK)}`),
      ).toBeVisible();
      await expect(undo(page)).toHaveCount(0);
      expect(shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);
    });

    test("leaves Bookmark on the tonal colour, with its label, behind a row swiped open a little", async ({
      page,
    }) => {
      await openSeries(page);

      await lift(await drag(page, PLAIN_BOOK, -SHORT_SWIPE));

      const action = bookRow(page, PLAIN_BOOK).getByRole("button", {
        name: "Bookmark",
        exact: true,
      });
      await expect(action).toBeVisible();
      await expect(action).toHaveText("Bookmark");
      await expect(action.locator("xpath=..")).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-native-row-current"),
      );
      await expect(action).toHaveCSS(
        "color",
        await tokenColour(page, "--color-native-on-row-current"),
      );
    });

    test("bookmarks the book from Bookmark left by a short swipe, and says so", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, PLAIN_BOOK, -SHORT_SWIPE));

      await bookRow(page, PLAIN_BOOK)
        .getByRole("button", { name: "Bookmark", exact: true })
        .click();

      await expect.poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([0]);
      await expect(
        notice(page, `Bookmarked ${shelf.titleOf(PLAIN_BOOK)}`),
      ).toHaveAttribute("aria-live", "polite");
      await undo(page).click();
      await expect.poll(() => shelf.bookmarkedPagesOf(PLAIN_BOOK)).toEqual([]);
    });

    test("takes the bookmark off from Remove bookmark left by a short swipe", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, BOOKMARKED_BOOK, -SHORT_SWIPE));

      await bookRow(page, BOOKMARKED_BOOK)
        .getByRole("button", { name: "Remove bookmark" })
        .click();

      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([]);
      await expect(
        notice(page, `Bookmark removed from ${shelf.titleOf(BOOKMARKED_BOOK)}`),
      ).toBeVisible();
      await undo(page).click();
      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([0]);
    });

    for (const { side, share } of [
      { side: "left", share: -SHORT_SWIPE },
      { side: "right", share: SHORT_SWIPE },
    ] as const) {
      test(`draws a ${side} swipe short of acting in grey, with its icon alone at 85%`, async ({
        page,
      }) => {
        await openSeries(page);

        const finger = await drag(page, PLAIN_BOOK, share);

        const action = bookRow(page, PLAIN_BOOK).locator("[data-swipe-action]");
        await expect(action.locator("xpath=..")).toHaveCSS(
          "background-color",
          await tokenColour(page, "--color-chip"),
        );
        await expect(action).toHaveText("");
        const icon = action.locator("svg, [data-icon]");
        await expect(icon).toBeVisible();
        await expect
          .poll(async () => (await boxOf(icon)).width)
          .toBeCloseTo(ACTION_ICON_PX * SHORT_ICON_SCALE, 1);
        await lift(finger);
      });
    }

    for (const { side, share, label } of [
      { side: "left", share: -FULL_SWIPE, label: "Bookmark" },
      { side: "right", share: FULL_SWIPE, label: "Mark read" },
    ] as const) {
      test(`draws a ${side} swipe past acting in the tonal colour, its icon grown to full size beside ${label}`, async ({
        page,
      }) => {
        await openSeries(page);

        const finger = await drag(page, PLAIN_BOOK, share);

        const action = bookRow(page, PLAIN_BOOK).locator("[data-swipe-action]");
        await expect(action.locator("xpath=..")).toHaveCSS(
          "background-color",
          await tokenColour(page, "--color-native-row-current"),
        );
        await expect(action).toHaveText(label);
        await expect
          .poll(
            async () => (await boxOf(action.locator("svg, [data-icon]"))).width,
          )
          .toBe(ACTION_ICON_PX);
        const icon = await boxOf(action.locator("svg, [data-icon]"));
        const words = await labelBoxOf(action, label);
        expect(icon.x + icon.width).toBeLessThan(words.x);
        expect(
          Math.abs(icon.y + icon.height / 2 - (words.y + words.height / 2)),
        ).toBeLessThanOrEqual(1);
        await lift(finger);
      });
    }

    for (const { side, share, label } of [
      { side: "left", share: -SHORT_SWIPE, label: "Bookmark" },
      { side: "right", share: SHORT_SWIPE, label: "Mark read" },
    ] as const) {
      test(`rests a short ${side} swipe open on ${label} beside its icon, 24px in from both ends`, async ({
        page,
      }) => {
        await openSeries(page);

        await lift(await drag(page, PLAIN_BOOK, share));

        const action = bookRow(page, PLAIN_BOOK).getByRole("button", {
          name: label,
          exact: true,
        });
        await expect(action).toHaveText(label);
        await expect(action).toHaveCSS("font-size", "14px");
        await expect(action).toHaveCSS("font-weight", "500");
        await expect
          .poll(() => restingInsetsOf(page, PLAIN_BOOK, label))
          .toEqual({ icon: true, words: true });
        const icon = await boxOf(action.locator("svg, [data-icon]"));
        const words = await labelBoxOf(action, label);
        expect(icon.x + icon.width).toBeLessThan(words.x);
        expect(
          Math.abs(icon.y + icon.height / 2 - (words.y + words.height / 2)),
        ).toBeLessThanOrEqual(1);
      });
    }

    for (const { label, share, book, scale } of [
      {
        label: "Remove bookmark",
        share: -SHORT_SWIPE,
        book: BOOKMARKED_BOOK,
        scale: 1,
      },
      { label: "Mark unread", share: SHORT_SWIPE, book: READ_BOOK, scale: 1 },
      {
        label: "Remove bookmark",
        share: -SHORT_SWIPE,
        book: BOOKMARKED_BOOK,
        scale: RAISED_TEXT_SCALE,
      },
      {
        label: "Mark unread",
        share: SHORT_SWIPE,
        book: READ_BOOK,
        scale: RAISED_TEXT_SCALE,
      },
    ] as const) {
      test(`keeps ${label} inside the strip a short swipe rests open on, with text at ${String(scale * 100)}%`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        shelf = new FakeShelf([NOT_STARTED, NOT_STARTED, { state: "read" }]);
        shelf.bookmark(BOOKMARKED_BOOK);
        await openSeries(page);

        await lift(await drag(page, book, share));

        if (scale === 1) {
          await expect(
            bookRow(page, book).getByRole("button", {
              name: label,
              exact: true,
            }),
          ).toHaveText(label);
        }
        await expect
          .poll(() => restingContentOutsideStrip(page, book, label))
          .toBeLessThanOrEqual(0);
      });
    }

    test("fits the accessible Remove bookmark action in a narrow row at raised text size", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 200, height: 844 });
      await setTextScale(page, RAISED_TEXT_SCALE);
      await openSeries(page);

      await lift(await drag(page, BOOKMARKED_BOOK, -NARROW_SHORT_SWIPE));
      const action = bookRow(page, BOOKMARKED_BOOK).getByRole("button", {
        name: "Remove bookmark",
        exact: true,
      });
      await expect(action.locator("svg, [data-icon]")).toBeVisible();

      await expect
        .poll(() =>
          restingContentOutsideStrip(page, BOOKMARKED_BOOK, "Remove bookmark"),
        )
        .toBeLessThanOrEqual(0);

      await action.tap();
      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([]);
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    });

    test("removes a bookmark when Android delivers the touch release without a click", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, BOOKMARKED_BOOK, -SHORT_SWIPE));
      const row = bookRow(page, BOOKMARKED_BOOK);
      const action = row.getByRole("button", { name: "Remove bookmark" });
      await expect(action).toBeVisible();
      await settle(row);
      await action.evaluate((button) => {
        button.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            event.stopImmediatePropagation();
          },
          { capture: true },
        );
      });

      await action.tap();

      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([]);
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
    });

    test("removes a bookmark once when a swipe action gets both a touch release and a click", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, BOOKMARKED_BOOK, -SHORT_SWIPE));
      const action = bookRow(page, BOOKMARKED_BOOK).getByRole("button", {
        name: "Remove bookmark",
      });
      await expect(action).toBeVisible();

      await action.evaluate((button, touch) => {
        for (const type of ["pointerdown", "pointerup", "click"]) {
          button.dispatchEvent(
            new PointerEvent(type, {
              ...touch,
              bubbles: true,
              cancelable: true,
              detail: type === "click" ? 1 : 0,
            }),
          );
        }
      }, POINTER_TOUCH);

      await expect
        .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
        .toEqual([]);
      expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
    });

    for (const input of [
      { name: "Space", activate: (action: Locator) => action.press("Space") },
      {
        name: "an assistive click",
        activate: (action: Locator) => action.dispatchEvent("click"),
      },
    ]) {
      test(`removes a bookmark once when the swipe action receives ${input.name}`, async ({
        page,
      }) => {
        await openSeries(page);
        await lift(await drag(page, BOOKMARKED_BOOK, -SHORT_SWIPE));
        const action = bookRow(page, BOOKMARKED_BOOK).getByRole("button", {
          name: "Remove bookmark",
        });
        await expect(action).toBeVisible();

        await input.activate(action);

        await expect
          .poll(() => shelf.bookmarkedPagesOf(BOOKMARKED_BOOK))
          .toEqual([]);
        expect(shelf.bookmarksCleared).toEqual([[shelf.idOf(BOOKMARKED_BOOK)]]);
      });
    }

    test("keeps the bookmark when a swipe action's touch drags away, is cancelled, or is secondary", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, BOOKMARKED_BOOK, -SHORT_SWIPE));
      const action = bookRow(page, BOOKMARKED_BOOK).getByRole("button", {
        name: "Remove bookmark",
      });
      await expect(action).toBeVisible();
      const secondary = { ...POINTER_TOUCH, pointerId: 8, isPrimary: false };

      await action.dispatchEvent("pointerdown", POINTER_TOUCH);
      await action.dispatchEvent("pointermove", {
        ...POINTER_TOUCH,
        clientY: 20,
      });
      await action.dispatchEvent("pointerup", POINTER_TOUCH);
      await action.dispatchEvent("pointerdown", POINTER_TOUCH);
      await action.dispatchEvent("pointercancel", POINTER_TOUCH);
      await action.dispatchEvent("pointerup", POINTER_TOUCH);
      await action.dispatchEvent("pointerdown", secondary);
      await action.dispatchEvent("pointerup", secondary);
      await action.evaluate((button, touch) => {
        button.dispatchEvent(
          new PointerEvent("click", {
            ...touch,
            bubbles: true,
            cancelable: true,
            detail: 1,
          }),
        );
      }, secondary);

      await expect(action).toBeVisible();
      expect(shelf.bookmarksCleared).toEqual([]);
      expect(shelf.bookmarkedPagesOf(BOOKMARKED_BOOK)).toEqual([0]);
    });

    test("keeps Remove bookmark inside the strip a short swipe rests open on, right to left", async ({
      page,
    }) => {
      await openSeries(page);
      await page.evaluate(() => {
        document.documentElement.dir = "rtl";
      });

      await lift(await drag(page, BOOKMARKED_BOOK, SHORT_SWIPE));

      await expect
        .poll(() =>
          restingContentOutsideStrip(page, BOOKMARKED_BOOK, "Remove bookmark"),
        )
        .toBeLessThanOrEqual(0);
    });

    test("marks the book read from Mark read on the tonal colour, left by a short swipe right", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, PLAIN_BOOK, SHORT_SWIPE));
      const action = bookRow(page, PLAIN_BOOK).getByRole("button", {
        name: "Mark read",
      });
      await expect(action).toHaveText("Mark read");
      await expect(action.locator("xpath=..")).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-native-row-current"),
      );

      await expect
        .poll(() => restingInsetsOf(page, PLAIN_BOOK, "Mark read"))
        .toEqual({ icon: true, words: true });
      await action.tap();

      await expect.poll(() => shelf.marked.length).toBe(1);
    });

    test("says which chapter was marked and bookmarked by its number", async ({
      page,
    }) => {
      areNumbered = true;
      await openSeries(page);

      await swipeRight(page, PLAIN_BOOK);
      await expect(notice(page, "Marked Chapter 1 read")).toBeVisible();

      await swipeLeft(page, READ_BOOK);
      await expect(notice(page, "Bookmarked Chapter 3")).toBeVisible();
    });

    test("offers Undo after tapping the revealed mark action", async ({
      page,
    }) => {
      await openSeries(page);
      await lift(await drag(page, PLAIN_BOOK, SHORT_SWIPE));
      await expect
        .poll(() => restingInsetsOf(page, PLAIN_BOOK, "Mark read"))
        .toEqual({ icon: true, words: true });
      await bookRow(page, PLAIN_BOOK)
        .getByRole("button", { name: "Mark read", exact: true })
        .tap();

      await expect(
        notice(page, `Marked ${shelf.titleOf(PLAIN_BOOK)} read`),
      ).toBeVisible();
      await undo(page).click();

      await expect
        .poll(() => shelf.books[PLAIN_BOOK]?.reading)
        .toEqual(NOT_STARTED);
    });

    test("uses a stand-in for a delayed mark after leaving the series in Screenshot mode", async ({
      page,
    }) => {
      const delivery = Promise.withResolvers<undefined>();
      markDelivered = delivery.promise;
      await page.clock.install();
      await openSeries(page);
      await lift(await drag(page, PLAIN_BOOK, SHORT_SWIPE));
      await expect
        .poll(() => restingInsetsOf(page, PLAIN_BOOK, "Mark read"))
        .toEqual({ icon: true, words: true });
      await bookRow(page, PLAIN_BOOK)
        .getByRole("button", { name: "Mark read", exact: true })
        .tap();
      await expect.poll(() => shelf.marked.length).toBe(1);
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Library" })
        .click();
      await expect(page).toHaveURL(/\/$/u);
      await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
      await expect(
        page.getByText("Screenshot mode is on", { exact: true }),
      ).toBeAttached();

      delivery.resolve(undefined);
      await page.clock.fastForward(NOTICE_WINDOW_MS);

      await expect(notice(page, "Marked Book 1 read")).toBeVisible();
      await expect(
        page.getByText(shelf.titleOf(PLAIN_BOOK), { exact: false }),
      ).toHaveCount(0);
    });

    test("does nothing once Nothing is chosen for it", async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.swipeTowardStart", "nothing");
      });
      await openSeries(page);

      await swipeLeft(page, PLAIN_BOOK);
      await swipeRight(page, BOOKMARKED_BOOK);

      await expect.poll(() => shelf.marked.length).toBe(1);
      expect(shelf.bookmarked).toEqual([]);
      await expect(
        bookRow(page, PLAIN_BOOK).getByRole("button", { name: "Bookmark" }),
      ).toHaveCount(0);
    });
  },
);

async function swipeByPointer(
  page: Page,
  index: number,
  share: number,
): Promise<void> {
  const link = bookRow(page, index).getByRole("link");
  const box = await boxOf(link);
  const across = box.width * share;
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = (moved: number) => ({
    pointerType: "touch",
    pointerId: FINGER_ID,
    isPrimary: true,
    clientX: start.x + moved,
    clientY: start.y,
  });
  await link.dispatchEvent("pointerdown", at(0));
  for (const moved of [across / 4, across / 2, across]) {
    await link.dispatchEvent("pointermove", at(moved));
  }
  await link.dispatchEvent("pointerup", at(across));
}

test.describe("swiping a book where Bookmark isn't offered", () => {
  test.beforeEach(({ page, platform }) => {
    test.skip(platform === "android", "Android phones offer Bookmark");
    test.skip(
      viewportOf(page).width >= EXPANDED_MIN_WIDTH,
      "books swipe in the list below wide screens",
    );
  });

  test("reveals nothing on a short swipe left", async ({ page }) => {
    await openSeries(page);

    await swipeByPointer(page, PLAIN_BOOK, -SHORT_SWIPE);
    await swipeByPointer(page, BOOKMARKED_BOOK, SHORT_SWIPE);

    await expect(
      bookRow(page, BOOKMARKED_BOOK).getByRole("button", { name: "Mark read" }),
    ).toBeVisible();
    await expect(
      bookRow(page, PLAIN_BOOK).getByRole("button", { name: /bookmark/i }),
    ).toHaveCount(0);
    expect(shelf.bookmarked).toEqual([]);
  });

  test("marks the book read from Mark read left by a short swipe right", async ({
    page,
  }) => {
    await openSeries(page);
    await swipeByPointer(page, PLAIN_BOOK, SHORT_SWIPE);

    await bookRow(page, PLAIN_BOOK)
      .getByRole("button", { name: "Mark read" })
      .click();

    await expect
      .poll(() => shelf.marked)
      .toEqual([{ books: [shelf.idOf(PLAIN_BOOK)], mark: "read" }]);
    expect(shelf.bookmarked).toEqual([]);
  });
});
