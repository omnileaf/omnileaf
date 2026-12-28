import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { entry, seriesTitle, THURSDAY_EVENING } from "./history-entries.ts";

const BOOK = 4;
const BOOK_TITLE = seriesTitle(BOOK);
const REMOVAL_MARK = 7;
const ENTRY = entry(BOOK, "2026-10-08T21:40:00.000Z", {
  state: "page",
  page: 14,
  pageCount: 192,
});
const PAST_THE_UNDO_WINDOW_MS = 11_000;
const TIMES_PAST_IT = 3;

let isRemoved = false;
let broughtBack: { book: string; mark: number | null }[] = [];

const HISTORY: FakeBackend = {
  ...DEFAULT_BACKEND,
  readingHistory: () => ({
    entries: isRemoved ? [] : [ENTRY],
    next: null,
  }),
  removeFromHistory: () => {
    isRemoved = true;
    return REMOVAL_MARK;
  },
  restoreToHistory: (book, mark) => {
    isRemoved = false;
    broughtBack.push({ book, mark });
    return null;
  },
};

function moreFor(page: Page): Locator {
  return page.getByRole("button", {
    name: `More for ${BOOK_TITLE}, Volume 4`,
  });
}

async function removeTheBook(page: Page): Promise<Locator> {
  await page.clock.install({ time: THURSDAY_EVENING });
  await page.goto("/history");
  await moreFor(page).click();
  await page.getByRole("menuitem", { name: "Remove from History" }).click();
  const notice = page
    .getByRole("region", { name: /^Notifications/u })
    .getByRole("listitem")
    .filter({ hasText: "Removed from History" });
  await expect(notice).toBeVisible();
  await expect(moreFor(page)).toHaveCount(0);
  return notice;
}

test.describe("Undo on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's snackbar");
    isRemoved = false;
    broughtBack = [];
  });

  test.describe("with a screen reader on", () => {
    test.use({ backend: { ...HISTORY, screenReaderIsRunning: () => true } });

    test("stays past its time and still brings the entry back", async ({
      page,
    }) => {
      const notice = await removeTheBook(page);

      for (let time = 0; time < TIMES_PAST_IT; time++) {
        await page.clock.runFor(PAST_THE_UNDO_WINDOW_MS);
      }

      await expect(notice).toBeVisible();
      await notice.getByRole("button", { name: "Undo" }).click();
      await expect(moreFor(page)).toBeVisible();
      expect(broughtBack).toEqual([{ book: ENTRY.book, mark: REMOVAL_MARK }]);
    });
  });

  test.describe("with no screen reader on", () => {
    test.use({ backend: HISTORY });

    test("goes once its time is up", async ({ page }) => {
      const notice = await removeTheBook(page);

      await page.clock.runFor(PAST_THE_UNDO_WINDOW_MS);

      await expect(notice).toHaveCount(0);
      expect(broughtBack).toEqual([]);
    });
  });
});
