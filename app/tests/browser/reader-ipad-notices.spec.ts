import type { Locator, Page } from "@playwright/test";

import {
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  BOOK_ID,
  readerBackend,
  readerBook,
  servePages,
  tallStripBook,
} from "./reader-book.ts";

const PAGE = 14;
const ON_PAGE_14 = {
  reading: { state: "started", page: PAGE },
  startPage: PAGE - 1,
} as const;
const HELD = {
  upright: { width: 834, height: 1194 },
  "on its side": { width: 1194, height: 834 },
};
const CARDS = [
  {
    card: "the long strip's note",
    name: "Opened as a long strip",
    book: { ...tallStripBook(), ...ON_PAGE_14 },
  },
  {
    card: "the tap guide",
    name: /to turn pages$/u,
    book: readerBook(ON_PAGE_14),
  },
] as const;

testOnlyInItsWebview("ios");

test.use({
  platform: "ios",
  hasTouch: true,
  isMobile: true,
  hasSeenReaderGuide: false,
});

function resumeNotice(page: Page): Locator {
  return page
    .getByRole("region", { name: "Notifications F6" })
    .getByRole("listitem")
    .filter({ hasText: `Back on page ${String(PAGE)}` });
}

for (const [held, size] of Object.entries(HELD)) {
  for (const { card, name, book } of CARDS) {
    test.describe(`an iPad ${held}`, () => {
      test.use({
        viewport: size,
        screen: size,
        backend: {
          ...readerBackend(DEFAULT_BACKEND),
          appInfo: onPlatform("ios").backend.appInfo,
          openBook: () => book,
        },
      });

      test(`rests the resume notice clear of ${card}`, async ({ page }) => {
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        const shown = page.getByRole("note", { name });
        await expect(shown).toBeVisible();
        await expect(resumeNotice(page)).toBeVisible();
        await settle(resumeNotice(page));

        await expect
          .poll(async () =>
            boxesOverlap(await boxOf(shown), await boxOf(resumeNotice(page))),
          )
          .toBe(false);
      });
    });
  }
}
