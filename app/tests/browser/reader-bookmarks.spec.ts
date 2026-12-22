import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import {
  CommandFailure,
  commandsAsked,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  BOOK_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NOT_STARTED,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

interface BookmarkChange {
  readonly pages: readonly number[];
  readonly isBookmarked: boolean;
}

const changes: BookmarkChange[] = [];

function keepingBookmarks(kept: number[]): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND),
    openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: kept }),
    bookmarkPages: (book, pages, isBookmarked) => {
      expect(book).toBe(BOOK_ID);
      changes.push({ pages, isBookmarked });
      return null;
    },
  };
}

test.beforeEach(() => {
  changes.length = 0;
});

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function bookmark(page: Page, name = "Bookmark this page"): Locator {
  return page.locator("main > header").getByRole("button", { name });
}

function settlingRibbon(ribbon: Locator): Locator {
  return ribbon.locator(".motion-reader\\:animate-bookmark-settle");
}

async function observeSettles(ribbon: Locator): Promise<void> {
  await ribbon.evaluate((button) => {
    button.dataset.settles = "0";
    button.addEventListener("animationstart", (event) => {
      if (
        event instanceof AnimationEvent &&
        event.animationName === "bookmark-settle"
      ) {
        button.dataset.settles = String(Number(button.dataset.settles) + 1);
      }
    });
  });
}

function toast(page: Page, opening: string): Locator {
  return page
    .getByRole("region", { name: "Notifications F6" })
    .getByRole("listitem")
    .filter({ hasText: opening });
}

test.describe("a book in a library that keeps bookmarks", () => {
  test.use({ backend: keepingBookmarks([]) });

  test("bookmarks the page shown, keeps the bookmark pressed and offers Undo", async ({
    page,
  }) => {
    await openBook(page);

    await bookmark(page).click();

    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    const shown = toast(page, "Page 1 bookmarked");
    await expect(shown).toBeVisible();
    await shown.getByRole("button", { name: "Undo" }).click();
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
    expect(changes).toEqual([
      { pages: [0], isBookmarked: true },
      { pages: [0], isBookmarked: false },
    ]);
  });

  test("names both pages shown side by side, in its label and its toast", async ({
    page,
  }) => {
    await openBook(page);
    await page
      .getByRole("group", { name: "Quick settings" })
      .getByRole("button", { name: "Two pages" })
      .click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("m");

    await bookmark(page, "Bookmark these pages").click();

    await expect(toast(page, "Pages 2–3 bookmarked")).toBeVisible();
    expect(changes).toEqual([{ pages: [1, 2], isBookmarked: true }]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`a bookmarked page has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openBook(page);
      await bookmark(page).click();
      await expect(toast(page, "Page 1 bookmarked")).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("a page already bookmarked", () => {
  test.use({ backend: keepingBookmarks([0]) });

  test("removes the bookmark on a second press, and offers Undo", async ({
    page,
  }) => {
    await openBook(page);
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");

    await bookmark(page).click();

    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
    await expect(toast(page, "Bookmark on page 1 removed")).toBeVisible();
    expect(changes).toEqual([{ pages: [0], isBookmarked: false }]);
  });
});

for (const isBookmarked of [false, true]) {
  test.describe(`a failed ${isBookmarked ? "removal" : "save"}`, () => {
    test.use({
      backend: {
        ...keepingBookmarks(isBookmarked ? [0] : []),
        bookmarkPages: (book, pages, isOn) => {
          expect(book).toBe(BOOK_ID);
          changes.push({ pages, isBookmarked: isOn });
          if (changes.length === 1) {
            throw failedBookmark();
          }
          return null;
        },
      },
    });

    test("preserves the ribbon and retries the original write", async ({
      page,
    }) => {
      await openBook(page);
      const ribbon = bookmark(page);
      await observeSettles(ribbon);

      await ribbon.click();
      const retry = toast(
        page,
        "Couldn’t change the bookmark on page 1",
      ).getByRole("button", {
        name: "Try again",
      });
      await expect(retry).toBeVisible();
      await expect(ribbon).toHaveAttribute(
        "aria-pressed",
        String(isBookmarked),
      );
      await expect(ribbon).toHaveAttribute("data-settles", "0");
      await retry.click();

      await expect(ribbon).toHaveAttribute(
        "aria-pressed",
        String(!isBookmarked),
      );
      expect(changes).toEqual([
        { pages: [0], isBookmarked: !isBookmarked },
        { pages: [0], isBookmarked: !isBookmarked },
      ]);
    });
  });
}

function failedBookmark(): CommandFailure {
  return new CommandFailure({
    code: "internal",
    message: "something went wrong inside the app",
  });
}

test.describe("confirmation of a bookmark save", { tag: "@native" }, () => {
  let saved: PromiseWithResolvers<null>;

  test.use({
    backend: {
      ...keepingBookmarks([1]),
      bookmarkPages: (book, pages, isBookmarked) => {
        expect(book).toBe(BOOK_ID);
        changes.push({ pages, isBookmarked });
        return changes.length === 1 ? saved.promise : null;
      },
    },
  });

  test.beforeEach(() => {
    saved = Promise.withResolvers<null>();
  });

  for (const motion of ["enabled", "reduced", "off"] as const) {
    test(`fills after a delayed save with reader motion ${motion}`, async ({
      page,
      hasTouch,
      platform,
    }) => {
      await page.emulateMedia({
        reducedMotion: motion === "reduced" ? "reduce" : "no-preference",
      });
      if (motion === "off") {
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.animationsStill", "reader");
        });
      }
      await openBook(page);
      const ribbon = bookmark(page);
      const shown = page.getByRole("img", { name: "Page 1", exact: true });
      await expect(shown).toBeVisible();
      const readingBounds = await shown.boundingBox();
      await observeSettles(ribbon);

      if (hasTouch) {
        await ribbon.tap();
        await ribbon.dispatchEvent("click");
      } else {
        await ribbon.focus();
        await page.keyboard.press("Enter");
        await page.keyboard.press("Space");
      }
      await expect
        .poll(() => changes)
        .toEqual([{ pages: [0], isBookmarked: true }]);
      await expect(ribbon).toHaveAttribute("aria-pressed", "false");
      await expect(ribbon).toHaveAttribute("aria-disabled", "true");
      saved.resolve(null);

      await expect(ribbon).toHaveAttribute("aria-pressed", "true");
      await expect(ribbon).not.toHaveAttribute("aria-disabled", "true");
      if (motion === "enabled") {
        await expect(ribbon).toHaveAttribute("data-settles", "1");
      } else {
        await expect(ribbon).toHaveAttribute("data-settles", "0");
      }
      await expect(settlingRibbon(ribbon)).toHaveCount(0);
      if (platform !== undefined) {
        await expect(toast(page, "Page 1 bookmarked")).toHaveCount(0);
      }
      expect(changes).toHaveLength(1);
      await expect(shown).toBeVisible();
      expect(await shown.boundingBox()).toEqual(readingBounds);
    });
  }
  test("keeps Undo for the saved page without settling on a different page", async ({
    page,
    platform,
  }) => {
    await openBook(page);
    await observeSettles(bookmark(page));
    await bookmark(page).click();
    await expect(bookmark(page)).toHaveAttribute("aria-disabled", "true");

    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toBeVisible();
    saved.resolve(null);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);

    const savedPage = toast(page, "Page 1 bookmarked");
    if (platform === undefined) {
      await expect(
        savedPage.getByRole("button", { name: "Undo" }),
      ).toBeVisible();
    } else {
      await expect(savedPage).toHaveCount(0);
    }
    await expect(bookmark(page)).toHaveAttribute("data-settles", "0");
    await page.keyboard.press("ArrowLeft");
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("m");
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
    await expect(settlingRibbon(bookmark(page))).toHaveCount(0);
  });

  test("offers Undo for a delayed removal after turning the page", async ({
    page,
  }) => {
    await openBook(page);
    await turnForward(page, 2);
    await bookmark(page).click();
    await expect(bookmark(page)).toHaveAttribute("aria-disabled", "true");

    await turnForward(page, 3);
    saved.resolve(null);
    const removed = toast(page, "Bookmark on page 2 removed");
    await removed.getByRole("button", { name: "Undo" }).click();

    await expect
      .poll(() => changes)
      .toEqual([
        { pages: [1], isBookmarked: false },
        { pages: [1], isBookmarked: true },
      ]);
  });

  test("offers a targeted retry after a delayed save fails on another page", async ({
    page,
  }) => {
    await openBook(page);
    const ribbon = bookmark(page);
    await observeSettles(ribbon);
    await ribbon.click();
    await expect(ribbon).toHaveAttribute("aria-disabled", "true");

    await turnForward(page, 2);
    saved.reject(failedBookmark());
    const retry = toast(
      page,
      "Couldn’t change the bookmark on page 1",
    ).getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(ribbon).toHaveAttribute("data-settles", "0");
    await retry.click();

    await expect
      .poll(() => changes)
      .toEqual([
        { pages: [0], isBookmarked: true },
        { pages: [0], isBookmarked: true },
      ]);
    await expect(ribbon).toHaveAttribute("data-settles", "0");
  });

  test("does not show a failure or retry after leaving the reader", async ({
    page,
  }) => {
    await openBook(page);
    await bookmark(page).click();
    await expect(bookmark(page)).toHaveAttribute("aria-disabled", "true");

    await page
      .getByRole("main")
      .getByRole("link", { name: `Back to ${BOOK_SERIES_TITLE}`, exact: true })
      .click();
    await expect(page).toHaveURL(/\/series\//u);
    saved.reject(failedBookmark());
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);

    await expect(
      toast(page, "Couldn’t change the bookmark on page 1"),
    ).toHaveCount(0);
  });
});

async function turnForward(page: Page, number: number): Promise<void> {
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("img", { name: `Page ${String(number)}`, exact: true }),
  ).toBeVisible();
  const show = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await show.isVisible()) {
    await show.click();
  }
}

test.describe("recovering a failed bookmark write alongside Undo", () => {
  let secondWrite: PromiseWithResolvers<null>;

  test.use({
    backend: {
      ...keepingBookmarks([]),
      bookmarkPages: (book, pages, isBookmarked) => {
        expect(book).toBe(BOOK_ID);
        changes.push({ pages, isBookmarked });
        return changes.length === 2 ? secondWrite.promise : null;
      },
    },
  });

  test.beforeEach(() => {
    secondWrite = Promise.withResolvers<null>();
  });

  test("keeps page 2 retry when page 1 Undo was queued behind it", async ({
    page,
  }) => {
    await openBook(page);
    await bookmark(page).click();
    const undo = toast(page, "Page 1 bookmarked").getByRole("button", {
      name: "Undo",
    });
    await expect(undo).toBeVisible();

    await turnForward(page, 2);
    await bookmark(page).click();
    await expect(bookmark(page)).toHaveAttribute("aria-disabled", "true");
    await undo.click();
    secondWrite.reject(failedBookmark());

    await expect.poll(() => changes).toHaveLength(3);
    const retry = toast(
      page,
      "Couldn’t change the bookmark on page 2",
    ).getByRole("button", { name: "Try again" });
    await retry.click();
    await expect
      .poll(() => changes)
      .toEqual([
        { pages: [0], isBookmarked: true },
        { pages: [1], isBookmarked: true },
        { pages: [0], isBookmarked: false },
        { pages: [1], isBookmarked: true },
      ]);
  });

  test("offers retry for an Undo that fails after closing the book", async ({
    page,
  }) => {
    await openBook(page);
    await bookmark(page).click();
    const undo = toast(page, "Page 1 bookmarked").getByRole("button", {
      name: "Undo",
    });
    await expect(undo).toBeVisible();

    await page
      .getByRole("link", { name: `Back to ${BOOK_SERIES_TITLE}`, exact: true })
      .click();
    await expect(page).toHaveURL(/\/series\//u);
    await undo.click();
    await expect.poll(() => changes).toHaveLength(2);
    secondWrite.reject(failedBookmark());
    const retry = toast(
      page,
      "Couldn’t change the bookmark on page 1",
    ).getByRole("button", { name: "Try again" });
    await retry.click();

    await expect
      .poll(() => changes)
      .toEqual([
        { pages: [0], isBookmarked: true },
        { pages: [0], isBookmarked: false },
        { pages: [0], isBookmarked: false },
      ]);
  });
});
