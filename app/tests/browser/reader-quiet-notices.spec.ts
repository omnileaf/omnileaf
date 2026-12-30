import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { stopTheClock } from "./stopped-clock.ts";

const ON_PAGE_14 = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

/** Far less than a notice stays, as a browser just started can draw nothing for longer than that and a click waits to see the button at rest. */
const STOPPED_AHEAD_MS = 100;
const TABLET = { width: 820, height: 1180 };

const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);

function readsQuietly(platform: Platform | undefined): boolean {
  return platform === "ios" || platform === "android";
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function notice(page: Page, opening: string): Locator {
  return page
    .getByRole("region", { name: "Notifications F6" })
    .getByRole("listitem")
    .filter({ hasText: opening });
}

async function expectNotice(
  shown: Locator,
  platform: Platform | undefined,
): Promise<void> {
  if (readsQuietly(platform)) {
    await expect(shown).toHaveCount(0);
  } else {
    await expect(shown).toBeVisible();
  }
}

test.describe("Screenshot mode in the reader", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    },
  });

  test("dismisses the next book's real name when it turns on", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.skipUpNext", "on");
    });
    await openBook(page);
    await page.keyboard.press("End");
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    const opening = notice(page, `Now reading ${NEXT_BOOK.title}`);
    await expect(opening).toBeVisible();

    await page.keyboard.press("Control+Shift+H");

    expect(await opening.count()).toBe(0);
  });
});

test.describe("the reader on a phone", { tag: "@native" }, () => {
  test.describe("a half-read book", () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => readerBook(ON_PAGE_14),
      },
    });

    test("opens on its saved page without a notice", async ({
      page,
      platform,
    }) => {
      await openBook(page);

      await expect(
        page.getByRole("img", { name: "Page 14", exact: true }),
      ).toBeVisible();
      await expectNotice(notice(page, "Back on page 14"), platform);
    });

    test("resumes on the saved page and offers Start over with page counts off", async ({
      page,
      platform,
    }) => {
      await page.setViewportSize(TABLET);
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.readerSettings.all",
          JSON.stringify({ showsPageCount: false, layout: "one" }),
        );
      });
      await page.clock.install();
      await openBook(page);

      const slider = page.getByRole("slider", { name: "Page" });
      await expect(
        page.getByRole("img", { name: "Page 14", exact: true }),
      ).toBeVisible();
      await expect(slider).toHaveAttribute("aria-valuetext", "Page 14 of 30");
      await expect(notice(page, "Back on page 14")).toHaveCount(0);
      const resumed = notice(page, `Resuming ${BOOK_TITLE}`);
      if (platform === "android") {
        await expect(resumed).toHaveCount(0);
      } else {
        await expect(resumed).toBeVisible();
        await stopTheClock(page, STOPPED_AHEAD_MS);
        await resumed.getByRole("button", { name: "Start over" }).click();
        await page.clock.resume();
        await expect(
          page.getByRole("img", { name: "Page 1", exact: true }),
        ).toBeVisible();
      }
    });

    test("still says where it opened on a tablet, except on Android", async ({
      page,
      platform,
    }) => {
      await page.setViewportSize(TABLET);

      await openBook(page);

      const shown = notice(page, "Back on page 14");
      if (platform === "android") {
        await expect(
          page.getByRole("img", { name: "Page 14", exact: true }),
        ).toBeVisible();
        await expect(shown).toHaveCount(0);
        return;
      }
      await expect(shown).toBeVisible();
    });
  });

  test.describe("a book its details say reads right to left", () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          readingDirection: "rightToLeft",
        }),
      },
    });

    test("turns the right way without a notice", async ({ page, platform }) => {
      await openBook(page);

      await expectNotice(notice(page, "Reading right to left"), platform);
    });
  });

  test.describe("a library that keeps bookmarks", () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
        bookmarkPages: () => null,
        addBookmarksUndoable: (added) => ({ added, undo: 1 }),
      },
    });

    test("fills the bookmark without a notice", async ({ page, platform }) => {
      await openBook(page);
      const bookmark = page
        .locator("main > header")
        .getByRole("button", { name: "Bookmark this page" });

      await pressControl(bookmark);

      await expect(bookmark).toHaveAttribute("aria-pressed", "true");
      await expectNotice(notice(page, "Page 1 bookmarked"), platform);
    });
  });

  test.describe("with Skip Up next on", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
      },
    });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.skipUpNext", "on");
      });
    });

    test("opens the next book without a notice", async ({ page, platform }) => {
      await openBook(page);
      await page.keyboard.press("End");
      await expect(
        page.getByRole("img", {
          name: `Page ${String(PAGE_COUNT)}`,
          exact: true,
        }),
      ).toBeVisible();

      await page.keyboard.press("ArrowRight");

      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
      await expectNotice(
        notice(page, `Now reading ${NEXT_BOOK.title}`),
        platform,
      );
    });
  });
});
