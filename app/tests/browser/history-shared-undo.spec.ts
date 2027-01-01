import type { Locator, Page } from "@playwright/test";

import {
  ErrorReports,
  expectTheNoticeToLapse,
  notices,
  refused,
} from "./failed-actions.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  bookId,
  bookTitle,
  entry,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";

const BOOKS: readonly WireEntry[] = [
  entry(4, "2026-10-08T21:00:00.000Z", { state: "end" }),
  entry(7, "2026-10-08T20:00:00.000Z", { state: "end" }),
  entry(1, "2026-10-08T19:00:00.000Z", { state: "end" }),
  entry(3, "2026-10-08T18:00:00.000Z", { state: "end" }),
];
const EARLIER_MARK = 1_700_000_000_000;
const REMOVED_MARK = 1_790_000_000_000;
const CLEARED_MARK = 1_780_000_000_000;
const REMOVED = "Removed from History";
const TWO_REMOVED = "2 removed from History";
const THREE_REMOVED = "3 removed from History";
const CLEARED = "History cleared";
const UNDO_IS_OFF = "Undo is off in Settings › Advanced.";
const REMOVE_FAILED = "Couldn’t remove it from History. Try again.";
const UNDO_FAILED = "Couldn’t undo. Try again.";

const reports = new ErrorReports();
let marks = new Map<string, number>();
let out = new Set<string>();
let isCleared = false;
let asked: string[] = [];
let refusesRemovalOf: string | undefined;
let refusesReturnOf: string | undefined;
let answersRemovalOf = new Map<string, Promise<void>>();

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    readingHistory: () => ({
      entries: isCleared ? [] : BOOKS.filter(({ book }) => !out.has(book)),
      next: null,
    }),
    removeFromHistory: async (book) => {
      await answersRemovalOf.get(book);
      if (refusesRemovalOf === book) {
        return refused();
      }
      const before = marks.get(book) ?? null;
      marks.set(book, REMOVED_MARK);
      out.add(book);
      return before;
    },
    restoreToHistory: (book, mark) => {
      asked.push(`${book} to ${String(mark)}`);
      if (refusesReturnOf === book) {
        return refused();
      }
      if (mark === null) {
        marks.delete(book);
      } else {
        marks.set(book, mark);
      }
      out.delete(book);
      return null;
    },
    clearHistory: () => {
      isCleared = true;
      return CLEARED_MARK;
    },
    restoreHistory: () => {
      isCleared = false;
      return null;
    },
    offerInterfaceErrorReport: reports.offer,
  },
});

test.beforeEach(() => {
  reports.clear();
  marks = new Map();
  out = new Set();
  isCleared = false;
  asked = [];
  refusesRemovalOf = undefined;
  refusesReturnOf = undefined;
  answersRemovalOf = new Map();
});

function rows(page: Page): Locator {
  return page.getByRole("main").getByRole("listitem");
}

function rowOf(page: Page, number: number): Locator {
  return rows(page).filter({ hasText: seriesTitle(number) });
}

async function openHistory(page: Page): Promise<void> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(rows(page)).toHaveCount(BOOKS.length);
}

async function askToRemove(page: Page, number: number): Promise<void> {
  await rowOf(page, number)
    .getByRole("button", {
      name: `More for ${seriesTitle(number)}, ${bookTitle(number)}`,
    })
    .click();
  const action = page
    .getByRole("menuitem", { name: "Remove from History" })
    .or(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Remove from History" }),
    );
  await action.click();
  await expect(action).toHaveCount(0);
}

async function remove(page: Page, number: number): Promise<void> {
  await askToRemove(page, number);
  await expect(rowOf(page, number)).toHaveCount(0);
}

async function expectOnlyNotice(page: Page, title: string): Promise<void> {
  await expect(notices(page).getByText(title, { exact: true })).toBeVisible();
  await expect(notices(page)).toHaveCount(1);
}

/** Waits for the notice on screen to go when another takes its place, as the two may say the same. */
async function untilNoticeReplaced(
  page: Page,
  replace: () => Promise<void>,
): Promise<void> {
  await expect(notices(page)).toHaveCount(1);
  await notices(page).evaluate((notice) => {
    notice.dataset.before = "";
  });
  await replace();
  await expect(page.locator("[data-before]")).toHaveCount(0);
}

async function undo(page: Page): Promise<void> {
  await notices(page).getByRole("button", { name: "Undo" }).click();
}

async function openFromMainNavigation(page: Page, name: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name })
    .click();
}

test.describe("books removed from History", { tag: "@native" }, () => {
  test("share one Undo that brings two back, each to its own mark", async ({
    page,
  }) => {
    marks.set(bookId(7), EARLIER_MARK);
    await openHistory(page);
    await remove(page, 4);
    await expectOnlyNotice(page, REMOVED);
    await remove(page, 7);
    await expectOnlyNotice(page, TWO_REMOVED);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
    await expect(notices(page)).toHaveCount(0);
    expect(asked).toEqual([
      `${bookId(4)} to null`,
      `${bookId(7)} to ${String(EARLIER_MARK)}`,
    ]);
  });

  test("share one Undo for three", async ({ page }) => {
    await openHistory(page);
    await remove(page, 4);
    await remove(page, 7);
    await remove(page, 1);
    await expectOnlyNotice(page, THREE_REMOVED);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
  });

  test("count anew once Undo has brought a book back and it is removed again", async ({
    page,
  }) => {
    await openHistory(page);
    await remove(page, 4);
    await undo(page);
    await expect(rowOf(page, 4)).toHaveCount(1);
    await expect(notices(page)).toHaveCount(0);
    await remove(page, 4);
    await expectOnlyNotice(page, REMOVED);

    await undo(page);

    await expect(rowOf(page, 4)).toHaveCount(1);
    expect(asked).toEqual([`${bookId(4)} to null`, `${bookId(4)} to null`]);
  });

  test("count a book read again and removed again once, and bring it back to its first mark", async ({
    page,
  }) => {
    await openHistory(page);
    await remove(page, 4);
    out.delete(bookId(4));
    await remove(page, 7);
    await expect(rowOf(page, 4)).toHaveCount(1);
    await expectOnlyNotice(page, TWO_REMOVED);
    await untilNoticeReplaced(page, () => remove(page, 4));
    await expectOnlyNotice(page, TWO_REMOVED);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
    expect(asked).toEqual([`${bookId(4)} to null`, `${bookId(7)} to null`]);
  });

  test("keep the first one's Undo when the second can't be removed", async ({
    page,
    platform,
  }) => {
    refusesRemovalOf = bookId(7);
    await openHistory(page);
    await remove(page, 4);
    await askToRemove(page, 7);
    const failure = notices(page).filter({ hasText: REMOVE_FAILED });
    if (platform !== "android") {
      await failure.getByRole("button", { name: "Dismiss" }).click();
      await expect(failure).toHaveCount(0);
    }
    await expectOnlyNotice(page, REMOVED);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
    await expect(failure).toHaveCount(platform === "android" ? 1 : 0);
    expect(asked).toEqual([`${bookId(4)} to null`]);
  });

  test("share one Undo that waits behind a warning on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android shows one notice at a time");
    refusesRemovalOf = bookId(3);
    await openHistory(page);
    await askToRemove(page, 3);
    await expectOnlyNotice(page, REMOVE_FAILED);
    await remove(page, 4);
    await remove(page, 7);
    await expectOnlyNotice(page, REMOVE_FAILED);

    await notices(page).getByRole("button", { name: "Dismiss" }).click();

    await expectOnlyNotice(page, TWO_REMOVED);
    await undo(page);
    await expect(rows(page)).toHaveCount(BOOKS.length);
    await expect(notices(page)).toHaveCount(0);
  });

  test("share one Undo when the second is asked for while the first is under way", async ({
    page,
  }) => {
    const first = Promise.withResolvers<undefined>();
    answersRemovalOf.set(bookId(4), first.promise);
    await openHistory(page);
    await askToRemove(page, 4);
    await remove(page, 7);
    await expectOnlyNotice(page, REMOVED);

    first.resolve(undefined);

    await expectOnlyNotice(page, TWO_REMOVED);
    await undo(page);
    await expect(rows(page)).toHaveCount(BOOKS.length);
    expect(asked).toEqual([`${bookId(7)} to null`, `${bookId(4)} to null`]);
  });

  test("offer to try only the one again that Undo could not bring back", async ({
    page,
  }) => {
    refusesReturnOf = bookId(4);
    await openHistory(page);
    await remove(page, 4);
    await remove(page, 7);
    await expectOnlyNotice(page, TWO_REMOVED);
    await undo(page);
    await expectOnlyNotice(page, UNDO_FAILED);
    await expect(rowOf(page, 7)).toHaveCount(1);
    await expect(rowOf(page, 4)).toHaveCount(0);
    refusesReturnOf = undefined;
    asked = [];

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
    expect(asked).toEqual([`${bookId(4)} to null`]);
    expect(reports.offered).toEqual([]);
  });

  test("start a new count once the notice has gone by itself", async ({
    page,
  }) => {
    await page.clock.install({ time: THURSDAY_EVENING });
    await page.goto("/history");
    await remove(page, 4);
    await expectTheNoticeToLapse(page, REMOVED);
    await page.clock.resume();
    await remove(page, 7);
    await expectOnlyNotice(page, REMOVED);

    await undo(page);

    await expect(rowOf(page, 7)).toHaveCount(1);
    await expect(rowOf(page, 4)).toHaveCount(0);
  });

  test("come back to a History opened again while the notice is up", async ({
    page,
  }) => {
    await openHistory(page);
    await remove(page, 4);
    await openFromMainNavigation(page, "Library");
    await openFromMainNavigation(page, "History");
    await expect(rows(page)).toHaveCount(BOOKS.length - 1);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
  });

  test("go on sharing one Undo after History was left and opened again", async ({
    page,
  }) => {
    await openHistory(page);
    await remove(page, 4);
    await openFromMainNavigation(page, "Library");
    await openFromMainNavigation(page, "History");
    await expect(rows(page)).toHaveCount(BOOKS.length - 1);
    await remove(page, 7);
    await expectOnlyNotice(page, TWO_REMOVED);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length);
  });

  test("stay out when History is cleared after them and that is undone", async ({
    page,
  }) => {
    await openHistory(page);
    await remove(page, 4);
    await page.getByRole("button", { name: "Clear History" }).click();
    await expectOnlyNotice(page, CLEARED);

    await undo(page);

    await expect(rows(page)).toHaveCount(BOOKS.length - 1);
    expect(asked).toEqual([]);
  });

  test.describe("with Undo turned off", () => {
    test.beforeEach(async ({ page }) => {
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
    });

    test("say each time that one was removed, with no Undo", async ({
      page,
    }) => {
      await openHistory(page);
      await remove(page, 4);
      await remove(page, 7);

      await expect(notices(page).first()).toContainText(REMOVED);
      await expect(page.getByText(TWO_REMOVED)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });

    test("leave a phone's cleared History saying where Undo is turned off", async ({
      page,
      platform,
    }) => {
      test.skip(platform === undefined, "a phone's own notice");
      await openHistory(page);

      await page.getByRole("button", { name: "Clear History" }).click();

      await expectOnlyNotice(page, CLEARED);
      await expect(
        notices(page).getByText(UNDO_IS_OFF, { exact: true }),
      ).toBeVisible();
    });
  });
});
