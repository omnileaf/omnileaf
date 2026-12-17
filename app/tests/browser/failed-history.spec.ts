import type { Locator, Page } from "@playwright/test";

import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  expectTheNoticeToLapse,
  notices,
  refused,
} from "./failed-actions.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGE_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  bookTitle,
  entry,
  seriesTitle,
  THURSDAY_EVENING,
} from "./history-entries.ts";

const BOOKS = [
  entry(4, "2026-10-08T21:40:00.000Z", {
    state: "page",
    page: 14,
    pageCount: 192,
  }),
  entry(7, "2026-10-08T08:12:00.000Z", { state: "end" }),
];
const reports = new ErrorReports();

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    readingHistory: () => ({ entries: BOOKS, next: null }),
    removeFromHistory: refused,
    clearHistory: refused,
    offerInterfaceErrorReport: reports.offer,
  },
});

test.beforeEach(() => {
  reports.clear();
});

function isDesktop(page: Page): boolean {
  return viewportOf(page).width >= LARGE_MIN_WIDTH;
}

function rows(page: Page): Locator {
  return page.getByRole("main").getByRole("listitem");
}

async function openHistory(page: Page): Promise<void> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(rows(page)).toHaveCount(BOOKS.length);
}

async function removeTheSecondEntry(page: Page): Promise<void> {
  await rows(page)
    .filter({ hasText: seriesTitle(7) })
    .getByRole("button", {
      name: `More for ${seriesTitle(7)}, ${bookTitle(7)}`,
    })
    .click();

  await page
    .getByRole("menuitem", { name: "Remove from History" })
    .or(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Remove from History" }),
    )
    .click();
}

test("says an entry couldn't be removed from History, keeps it and offers no error dialog", async ({
  page,
}) => {
  await openHistory(page);

  await removeTheSecondEntry(page);

  await expectOnlyTheFailureNotice(
    page,
    "Couldn’t remove it from History. Try again.",
    reports,
  );
  await expect(rows(page)).toHaveCount(BOOKS.length);
});

test("says History couldn't be cleared, keeps it and offers no error dialog", async ({
  page,
}) => {
  await openHistory(page);

  await page.getByRole("button", { name: "Clear History" }).click();

  await expectOnlyTheFailureNotice(
    page,
    "Couldn’t clear History. Try again.",
    reports,
  );
  await expect(rows(page)).toHaveCount(BOOKS.length);
});

test.describe(
  "History that can't be changed, on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android shows one notice at a time");
      await page.clock.install({ time: THURSDAY_EVENING });
      await page.goto("/history");
      await expect(rows(page)).toHaveCount(BOOKS.length);
    });

    test("lets the warning that an entry couldn't be removed go by itself", async ({
      page,
    }) => {
      await removeTheSecondEntry(page);

      await expectTheNoticeToLapse(
        page,
        "Couldn’t remove it from History. Try again.",
      );
    });

    test("lets the warning that History couldn't be cleared go by itself", async ({
      page,
    }) => {
      await page.getByRole("button", { name: "Clear History" }).click();

      await expectTheNoticeToLapse(page, "Couldn’t clear History. Try again.");
    });
  },
);

test.describe("History when its Undo is refused", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => ({ entries: BOOKS, next: null }),
      restoreToHistory: refused,
      restoreHistory: refused,
      offerInterfaceErrorReport: reports.offer,
    },
  });

  async function undo(page: Page): Promise<void> {
    await page
      .getByRole("region", { name: /^Notifications/u })
      .getByRole("button", { name: "Undo" })
      .click();
  }

  test("says the Undo of a removed entry failed, in one notice and no error dialog", async ({
    page,
  }) => {
    await openHistory(page);
    await rows(page)
      .filter({ hasText: seriesTitle(7) })
      .getByRole("button", {
        name: `More for ${seriesTitle(7)}, ${bookTitle(7)}`,
      })
      .click();
    const menu = isDesktop(page)
      ? page.getByRole("menu")
      : page.getByRole("dialog");
    await (
      isDesktop(page)
        ? menu.getByRole("menuitem", { name: "Remove from History" })
        : menu.getByRole("button", { name: "Remove from History" })
    ).click();

    await undo(page);

    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Couldn’t undo. Try again." }),
    ).toHaveCount(1);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    expect(reports.offered).toEqual([]);
  });

  test("says the Undo of clearing History failed, in one notice and no error dialog", async ({
    page,
  }) => {
    await openHistory(page);
    await page.getByRole("button", { name: "Clear History" }).click();

    await undo(page);

    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Couldn’t undo. Try again." }),
    ).toHaveCount(1);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    expect(reports.offered).toEqual([]);
  });
});

test.describe("retrying an Undo that failed in History", () => {
  let entries = BOOKS;
  const marker = 17;
  let restored: (number | null)[];

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => ({ entries, next: null }),
      clearHistory: () => {
        entries = [];
        return marker;
      },
      restoreHistory: (mark) => {
        restored.push(mark);
        if (restored.length === 1) {
          return refused();
        }
        entries = BOOKS;
        return null;
      },
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test.beforeEach(() => {
    entries = BOOKS;
    restored = [];
  });

  test("retries the same Clear History restore once and brings back its entries", async ({
    page,
  }) => {
    await openHistory(page);
    await page.getByRole("button", { name: "Clear History" }).click();
    await expect(rows(page)).toHaveCount(0);
    await notices(page).getByRole("button", { name: "Undo" }).click();
    const failed = notices(page).filter({
      hasText: "Couldn’t undo. Try again.",
    });
    await expect(failed).toHaveCount(1);

    const retry = failed.getByRole("button", { name: "Undo" });
    await expect(retry).toBeVisible();
    await retry.click();

    await expect(rows(page)).toHaveCount(BOOKS.length);
    await framesPassed(page);
    await expect(failed).toHaveCount(0);
    expect(restored).toEqual([marker, marker]);
    expect(reports.offered).toEqual([]);
  });
});
