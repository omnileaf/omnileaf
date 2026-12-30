import type { Locator, Page } from "@playwright/test";

import { notices } from "./failed-actions.ts";
import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const NOTICE_WINDOW_MS = 5_000;
const PAUSED_AHEAD_MS = 1_000;
/** Shorter than a notice takes to leave, so no step passes over that moment. */
const STEP_MS = 50;
const TABLET = { width: 820, height: 1180 };

const HALF_READ = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

function startOver(page: Page): Locator {
  return notices(page).getByRole("button", { name: "Start over" });
}

function pageShown(page: Page, number: number): Locator {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

/** Draws every notice at rest from the moment it is there until it is gone, so a tap finds it on any machine. */
async function drawNoticesAtRest(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `[data-sonner-toast][data-sonner-toast] {
      transition: none !important;
      transform: none !important;
      opacity: 1 !important;
    }`,
  });
}

/** Opens a half-read book with the page's clock moved by hand, up to the moment the time of its notice runs out. */
async function openUntilTheNoticeLeaves(page: Page): Promise<void> {
  await page.clock.install();
  await servePages(page);
  await page.clock.pauseAt(Date.now() + PAUSED_AHEAD_MS);
  await page.goto(`/read/${BOOK_ID}`);
  await drawNoticesAtRest(page);
  await expect
    .poll(async () => {
      await page.clock.runFor(STEP_MS);
      return startOver(page).count();
    })
    .toBe(1);
  await page.clock.runFor(NOTICE_WINDOW_MS - STEP_MS);
  await expect
    .poll(async () => {
      await page.clock.runFor(STEP_MS);
      return notices(page).getAttribute("data-removed");
    })
    .toBe("true");
}

async function tapWhereItIs(control: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(control);
  await control.page().touchscreen.tap(x + width / 2, y + height / 2);
}

test.describe("a notice whose time is up", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      openBook: () => readerBook(HALF_READ),
    },
  });

  test.beforeEach(({ hasTouch, platform }) => {
    test.skip(!hasTouch, "a finger taps it");
    test.skip(platform === "android", "a book opens there without a notice");
  });

  test("starts the book over when tapped while the notice leaves", async ({
    page,
    platform,
  }) => {
    if (platform === "ios") {
      await page.setViewportSize(TABLET);
    }
    await openUntilTheNoticeLeaves(page);

    await tapWhereItIs(startOver(page));

    await expect
      .poll(async () => {
        await page.clock.runFor(STEP_MS);
        return pageShown(page, 1).isVisible();
      })
      .toBe(true);
  });
});
