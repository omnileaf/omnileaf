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
  NEXT_BOOK,
  NOT_STARTED,
  pageGrownBack,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  withBookmarkReceipts,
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
  test.use({ backend: withBookmarkReceipts(keepingBookmarks([])) });

  test("bookmarks the page shown, keeps the bookmark pressed and offers Undo", async ({
    page,
  }) => {
    await openBook(page);

    await pressControl(bookmark(page));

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
    await pressControl(
      page
        .getByRole("group", { name: "Quick settings" })
        .getByRole("button", { name: "Two pages" }),
    );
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
      await pressControl(bookmark(page));
      await expect(toast(page, "Page 1 bookmarked")).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("a page already bookmarked", () => {
  test.use({ backend: withBookmarkReceipts(keepingBookmarks([0])) });

  test("removes the bookmark on a second press, and offers Undo", async ({
    page,
  }) => {
    await openBook(page);
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");

    await pressControl(bookmark(page));

    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
    await expect(toast(page, "Bookmark on page 1 removed")).toBeVisible();
    expect(changes).toEqual([{ pages: [0], isBookmarked: false }]);
  });
});

for (const isBookmarked of [false, true]) {
  test.describe(`a failed ${isBookmarked ? "removal" : "save"}`, () => {
    test.use({
      backend: withBookmarkReceipts({
        ...keepingBookmarks(isBookmarked ? [0] : []),
        bookmarkPages: (book, pages, isOn) => {
          expect(book).toBe(BOOK_ID);
          changes.push({ pages, isBookmarked: isOn });
          if (changes.length === 1) {
            throw failedBookmark();
          }
          return null;
        },
      }),
    });

    test("preserves the ribbon and retries the original write", async ({
      page,
    }) => {
      await openBook(page);
      const ribbon = bookmark(page);
      await observeSettles(ribbon);

      await pressControl(ribbon);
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
    backend: withBookmarkReceipts({
      ...keepingBookmarks([1]),
      bookmarkPages: (book, pages, isBookmarked) => {
        expect(book).toBe(BOOK_ID);
        changes.push({ pages, isBookmarked });
        return changes.length === 1 ? saved.promise : null;
      },
    }),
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
        await pressControl(ribbon, "tap");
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
    await pressControl(bookmark(page));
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
    await pressControl(bookmark(page));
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
    await pressControl(ribbon);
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
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    await ribbon.evaluate(
      () =>
        new Promise<void>((done) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              done();
            });
          });
        }),
    );
    await expect(ribbon).toHaveAttribute("data-settles", "0");
    await page.keyboard.press("ArrowLeft");
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await expect(ribbon).toHaveAttribute("aria-pressed", "true");
  });

  test("does not show a failure or retry after leaving the reader", async ({
    page,
  }) => {
    await openBook(page);
    await pressControl(bookmark(page));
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
  await revealControls(page);
}

async function revealControls(page: Page): Promise<void> {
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
    backend: withBookmarkReceipts({
      ...keepingBookmarks([]),
      bookmarkPages: (book, pages, isBookmarked) => {
        expect(book).toBe(BOOK_ID);
        changes.push({ pages, isBookmarked });
        return changes.length === 2 ? secondWrite.promise : null;
      },
    }),
  });

  test.beforeEach(() => {
    secondWrite = Promise.withResolvers<null>();
  });

  test("keeps page 2 retry when page 1 Undo was queued behind it", async ({
    page,
  }) => {
    await openBook(page);
    await pressControl(bookmark(page));
    const undo = toast(page, "Page 1 bookmarked").getByRole("button", {
      name: "Undo",
    });
    await expect(undo).toBeVisible();

    await turnForward(page, 2);
    await pressControl(bookmark(page));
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
    await pressControl(bookmark(page));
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
    const retry = toast(page, "Couldn’t undo. Try again.").getByRole("button", {
      name: "Undo",
    });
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

test.describe("bookmark recovery across book changes", () => {
  const kept = new Map<string, Set<number>>();
  const written: { book: string; pages: readonly number[]; on: boolean }[] = [];
  let delayed: PromiseWithResolvers<null>;
  let delayWrite: number;

  test.use({
    backend: withBookmarkReceipts({
      ...readerBackend(DEFAULT_BACKEND),
      openBook: (id) => {
        const book = readerBook(NOT_STARTED);
        return {
          ...book,
          ...(id === NEXT_BOOK.id
            ? {
                id,
                title: NEXT_BOOK.title,
                previous: { ...NEXT_BOOK, id: BOOK_ID, title: BOOK_TITLE },
                next: null,
              }
            : {}),
          bookmarkedPages: [...(kept.get(id) ?? [])],
        };
      },
      bookmarkPages: async (book, pages, on) => {
        written.push({ book, pages, on });
        if (written.length === delayWrite) {
          await delayed.promise;
        }
        const marked = kept.get(book) ?? new Set<number>();
        for (const page of pages) {
          if (on) marked.add(page);
          else marked.delete(page);
        }
        kept.set(book, marked);
        return null;
      },
    }),
  });

  test.beforeEach(() => {
    kept.clear();
    written.length = 0;
    delayed = Promise.withResolvers<null>();
    delayWrite = 1;
  });

  async function nextBook(page: Page): Promise<void> {
    await page.getByRole("link", { name: /Next chapter/u }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: NEXT_BOOK.title }),
    ).toBeAttached();
  }

  async function previousBook(page: Page): Promise<void> {
    await pressControl(page.getByRole("link", { name: /Previous chapter/u }));
    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeAttached();
  }

  function tryPage(page: Page, number: number): Locator {
    return toast(
      page,
      `Couldn’t change the bookmark on page ${String(number)}`,
    ).getByRole("button", { name: "Try again" });
  }

  for (const isOn of [false, true]) {
    test(`offers Undo for a late ${isOn ? "addition after closing the reader" : "removal without changing the next book"}`, async ({
      page,
    }) => {
      if (!isOn) {
        kept.set(BOOK_ID, new Set([0]));
      }
      await openBook(page);
      await pressControl(bookmark(page));
      await expect(bookmark(page)).toHaveAttribute("aria-disabled", "true");
      if (isOn) {
        await page
          .getByRole("link", {
            name: `Back to ${BOOK_SERIES_TITLE}`,
            exact: true,
          })
          .click();
        await expect(page).toHaveURL(/\/series\//u);
      } else {
        await nextBook(page);
      }

      delayed.resolve(null);
      const undo = toast(
        page,
        isOn ? "Page 1 bookmarked" : "Bookmark on page 1 removed",
      ).getByRole("button", {
        name: "Undo",
      });
      await expect(undo).toBeVisible();
      await undo.click();

      await expect
        .poll(() => written)
        .toEqual([
          { book: BOOK_ID, pages: [0], on: isOn },
          { book: BOOK_ID, pages: [0], on: !isOn },
        ]);
      if (!isOn) {
        await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
      }
      await expect.poll(() => kept.get(BOOK_ID)?.has(0)).toBe(!isOn);
    });
  }

  for (const edit of ["retry", "save again"] as const) {
    test(`reopening a book can ${edit} after a failed Undo on the next book`, async ({
      page,
    }) => {
      delayWrite = 2;
      kept.set(BOOK_ID, new Set([0]));
      await openBook(page);
      await pressControl(bookmark(page));
      const undo = toast(page, "Bookmark on page 1 removed").getByRole(
        "button",
        { name: "Undo" },
      );
      await expect(undo).toBeVisible();
      await nextBook(page);
      await undo.click();
      await expect.poll(() => written).toHaveLength(2);
      delayed.reject(failedBookmark());
      const failedUndo = toast(page, "Couldn’t undo. Try again.");
      const retry = failedUndo.getByRole("button", { name: "Undo" });
      await expect(retry).toBeVisible();
      await previousBook(page);

      if (edit === "retry") {
        await pressControl(
          page.getByRole("button", { name: "Reading settings" }),
        );
        await page
          .getByRole("combobox", { name: "Reading mode" })
          .selectOption({ label: "Long strip" });
        const marks = page.locator("[data-strip-rail] [data-rail-tick]");
        await expect(page.locator("[data-strip-rail]")).toBeVisible();
        await expect(marks).toHaveCount(0);
        await page.keyboard.press("Escape");
        await pageGrownBack(page);
        await retry.click();
        await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
        await expect(marks).toHaveCount(1);
        await expect.poll(() => kept.get(BOOK_ID)?.has(0)).toBe(true);
        expect(written.every((write) => write.book === BOOK_ID)).toBe(true);
      } else {
        await pressControl(bookmark(page));
        await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
        await pressControl(bookmark(page));
        await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
        await pressControl(bookmark(page));
        await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
        await toast(page, "Page 1 bookmarked")
          .and(page.locator("[data-front=true]"))
          .hover();
        await retry.click();
        await expect(
          toast(page, "This change can no longer be undone."),
        ).toBeVisible();
        await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");
        expect(written).toHaveLength(5);
      }
    });
  }

  test("keeps retry for only the unsaved page after a spread save fails", async ({
    page,
  }) => {
    await openBook(page);
    const quick = page.getByRole("group", { name: "Quick settings" });
    await pressControl(quick.getByRole("button", { name: "Two pages" }));
    await turnForward(page, 2);
    await pressControl(bookmark(page, "Bookmark these pages"));
    await expect(bookmark(page, "Bookmark these pages")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    delayed.reject(failedBookmark());
    await expect(
      toast(page, "Couldn’t change the bookmarks on pages 2–3"),
    ).toBeVisible();
    await quick
      .getByRole("button", { name: "Two pages", pressed: true })
      .click();
    await bookmark(page).click();
    await expect(bookmark(page)).toHaveAttribute("aria-pressed", "true");

    const remaining = tryPage(page, 3);
    await expect(remaining).toBeVisible();
    await toast(page, "Page 2 bookmarked").hover();
    await remaining.click();

    await expect
      .poll(() => written)
      .toEqual([
        { book: BOOK_ID, pages: [1, 2], on: true },
        { book: BOOK_ID, pages: [1], on: true },
        { book: BOOK_ID, pages: [2], on: true },
      ]);
  });
});
