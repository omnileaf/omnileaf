import type { Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  holdControls,
  markStripSeen,
  NEXT_BOOK,
  NOT_STARTED,
  READER_MORE,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

const FEW_PAGES = 3;
const USUAL_TEXT_SCALE = 1;

/** Notes every change to the page's own style from now on, by the properties it held after each. */
function watchPageStyle(page: Page) {
  return page.evaluateHandle(() => {
    const styles: string[] = [];
    new MutationObserver((changes) => {
      for (const { oldValue } of changes) {
        styles.push(
          `${oldValue ?? ""} → ${document.documentElement.getAttribute("style") ?? ""}`,
        );
      }
    }).observe(document.documentElement, {
      attributeFilter: ["style"],
      attributeOldValue: true,
    });
    return styles;
  });
}

test.describe(
  "the page's own style, which every element's is worked out from",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        readyBook: () => true,
        openBook: (id) => ({
          ...readerBook(NOT_STARTED, FEW_PAGES),
          id,
          next: id.toLowerCase() === BOOK_ID ? NEXT_BOOK : null,
        }),
      },
    });

    for (const scale of [USUAL_TEXT_SCALE, LARGEST_TEXT_SCALE]) {
      test(`is left alone as the bars come and go and the next book opens, at ${String(scale)}x text`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        await markStripSeen(page, {
          [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
        });
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await waitForTheBook(page);
        const more = page.getByRole("button", { name: READER_MORE });
        const bar = page.locator("[data-reader-bottom-bar]");
        await holdControls(more);
        await expect(bar).toHaveCSS("opacity", "1");
        const styles = await watchPageStyle(page);

        await more.evaluate((button) => {
          button.blur();
        });
        await page.keyboard.press("m");
        await expect(bar).toHaveCSS("opacity", "0");
        await page.keyboard.press("m");
        await expect(bar).toHaveCSS("opacity", "1");
        await page.keyboard.press("End");
        await settle(page.getByRole("main"));
        await page.keyboard.press("ArrowRight");
        await expect(bar).toHaveCount(0);
        await settle(page.getByRole("main"));
        await page.keyboard.press("ArrowRight");
        await expect(page).toHaveURL(new RegExp(`/read/${NEXT_BOOK.id}$`, "u"));
        await expect(bar).toHaveCount(1);
        await settle(page.getByRole("main"));
        await framesPassed(page);

        expect(await styles.evaluate((seen) => seen)).toEqual([]);
      });
    }
  },
);
