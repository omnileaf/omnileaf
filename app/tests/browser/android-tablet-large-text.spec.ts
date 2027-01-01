import type { Locator, Page } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import {
  boxOf,
  expect,
  setAndroidFontSize,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { markStripSeen, pressControl } from "./reader-book.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SIDEWAYS = { width: 1280, height: 800 };
const SMALL_SIDEWAYS = { width: 1180, height: 740 };
const UPRIGHT = { width: 820, height: 1180 };
const LARGE = 1.5;
const LARGEST = 2;
const SCALES = [1, LARGE, LARGEST];
const CHAPTERS = `/series/${sampleSeriesId(20)}`;
const VOLUMES = `/series/${sampleSeriesId(4)}`;
const BOOK = `/read/${sampleBookId(4, 3)}`;
const LAST_PAGE = "192";
const NOTICE_WIDTH = 404;
const NOTICE_MARGIN = 24;
const LEAST_GAP = 6;
const LEAST_PEEK = 0.25;
const MOST_PEEK = 0.8;
const HINT_LINES = 2;

async function openAt(page: Page, path: string, scale: number): Promise<void> {
  await markStripSeen(page, { "omnileaf.readerGuide.leftToRight": "seen" });
  await serveSampleArt(page);
  await page.goto("/");
  await page.goto(path);
  await setAndroidFontSize(page, scale);
}

/** Every piece of text in an element, line by line, as it is drawn. */
function linesOf(
  element: Locator,
): Promise<{ left: number; right: number; top: number; bottom: number }[]> {
  return element.evaluate((root) => {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const lines = [];
    while (texts.nextNode() !== null) {
      const text = texts.currentNode;
      if (
        text.textContent?.trim() === "" ||
        text.parentElement?.closest(".sr-only") !== null
      ) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const { left, right, top, bottom } of range.getClientRects()) {
        lines.push({ left, right, top, bottom });
      }
    }
    return lines;
  });
}

function isCut(element: Locator): Promise<boolean> {
  return element.evaluate((shown) => shown.scrollWidth > shown.clientWidth);
}

test.describe(
  "an Android tablet at Android's font size",
  { tag: "@native" },
  () => {
    testOnlyInItsWebview("android");
    test.skip(
      ({ isMobile }) => !isMobile,
      "only a touch screen's browser zooms the type",
    );
    test.use({
      platform: "android",
      viewport: SIDEWAYS,
      backend: sampleLibraryOn("android"),
    });

    for (const viewport of [SIDEWAYS, SMALL_SIDEWAYS]) {
      for (const scale of SCALES) {
        test.describe(`${String(viewport.width)}px wide at ${String(scale)}`, () => {
          test.use({ viewport });

          test("keeps a chapter's name, date, pages and progress apart", async ({
            page,
          }) => {
            await openAt(page, CHAPTERS, scale);
            const row = page.getByRole("row").filter({
              has: page.getByRole("link", { name: "Chapter 1", exact: true }),
            });
            await row.scrollIntoViewIfNeeded();
            const lines = await linesOf(row);

            for (const [index, line] of lines.entries()) {
              for (const other of lines.slice(index + 1)) {
                const isOver =
                  line.left < other.right &&
                  other.left < line.right &&
                  line.top < other.bottom - 1 &&
                  other.top < line.bottom - 1;
                expect(isOver).toBe(false);
              }
            }
            expect(
              await isCut(
                row.getByRole("link", { name: "Chapter 1", exact: true }),
              ),
            ).toBe(false);
            await expect(row).toContainText(/2026/u);
          });
        });
      }
    }

    for (const scale of [LARGE, LARGEST]) {
      test(`puts Up next's buttons one under the other at ${String(scale)}`, async ({
        page,
      }) => {
        await openAt(page, BOOK, scale);
        await expect(
          page.getByRole("img", { name: /^Page \d+$/u }).first(),
        ).toBeVisible();
        await page.keyboard.press("End");
        await expect(
          page.getByRole("img", { name: `Page ${LAST_PAGE}`, exact: true }),
        ).toBeVisible();
        await page.keyboard.press("ArrowRight");
        const read = page.getByRole("link", { name: /^Read Volume 4/u });
        const back = page.getByRole("link", { name: "Back to the series" });
        await expect(read).toBeVisible();
        await settle(page.getByRole("main"));

        for (const button of [read, back]) {
          expect(await isCut(button.locator("[data-action-label]"))).toBe(
            false,
          );
        }
        const [first, second] = [await boxOf(read), await boxOf(back)];
        expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
        expect(second.width).toBe(first.width);
      });
    }

    test("ends the reading settings' tabs partway through one", async ({
      page,
    }) => {
      await openAt(page, BOOK, LARGEST);
      await pressControl(
        page.getByRole("button", { name: "Reading settings" }),
      );
      const tabs = page
        .getByRole("complementary", { name: "Reading settings" })
        .getByRole("tablist");
      const row = await boxOf(tabs);
      const end = row.x + row.width;

      await expect
        .poll(async () => {
          const boxes = await Promise.all(
            (await tabs.getByRole("tab").all()).map((tab) => boxOf(tab)),
          );
          const cut = boxes.find(({ x, width }) => x < end && x + width > end);
          const shown = cut === undefined ? 0 : (end - cut.x) / cut.width;
          return shown >= LEAST_PEEK && shown <= MOST_PEEK;
        })
        .toBe(true);
    });

    test("keeps the words of Jump to a book's choices apart and Sort on one line", async ({
      page,
    }) => {
      await openAt(page, BOOK, LARGEST);
      await pressControl(
        page.getByRole("button", { name: /Jump to a book$/u }),
      );
      const panel = page.getByRole("complementary", { name: "Jump to a book" });
      const show = panel.getByRole("radiogroup");
      const sort = panel.getByRole("button", { name: /^Sort/u });
      await expect(sort).toContainText("In order");

      const sides = await show.getByRole("radio").evaluateAll((choices) =>
        choices.map((choice) => {
          const range = document.createRange();
          range.selectNodeContents(choice);
          const words = range.getBoundingClientRect();
          const box = choice.getBoundingClientRect();
          return Math.min(words.left - box.left, box.right - words.right);
        }),
      );
      expect(Math.min(...sides)).toBeGreaterThanOrEqual(LEAST_GAP);
      expect(await linesOf(sort)).toHaveLength(1);
    });

    test("puts the 18+ line above its choice", async ({ page }) => {
      await openAt(page, "/", 1);
      await page.getByRole("button", { name: "Sort and filter" }).tap();
      const filter = page.getByRole("dialog", { name: "Sort and filter" });
      const hint = filter.getByText("Adult age rating, or marked by hand.");
      const choice = filter.getByRole("radiogroup", { name: "18+" });
      await choice.scrollIntoViewIfNeeded();
      await settle(filter);

      const words = await boxOf(hint);
      expect((await linesOf(hint)).length).toBeLessThanOrEqual(HINT_LINES);
      expect((await boxOf(choice)).y).toBeGreaterThanOrEqual(
        words.y + words.height,
      );
    });

    test("shows both names of a series' folder whole", async ({ page }) => {
      await openAt(page, VOLUMES, LARGEST);
      const line = page.getByRole("paragraph").filter({
        has: page.getByRole("img", { name: "Folder" }),
      });

      for (const name of ["Sample Comics ›", "Sample Series 04"]) {
        const shown = line.getByText(name, { exact: true });
        await expect(shown).toBeVisible();
        expect(await isCut(shown)).toBe(false);
      }
    });

    for (const { viewport, width } of [
      { viewport: SIDEWAYS, width: NOTICE_WIDTH * LARGEST },
      { viewport: UPRIGHT, width: undefined },
    ]) {
      test.describe(`${String(viewport.width)}px wide`, () => {
        test.use({ viewport });

        test("widens a notice with its words, within the page", async ({
          page,
        }) => {
          await openAt(page, VOLUMES, LARGEST);
          await page
            .getByRole("button", { name: /^Mark (?:Sample Series 04 )?read$/u })
            .tap();
          const notice = page
            .locator("[data-sonner-toast]")
            .filter({ hasText: "read" });
          await expect(notice).toBeVisible();
          await settle(notice);
          const shown = await boxOf(notice);
          const main = await boxOf(page.getByRole("main"));

          expect(shown.x + shown.width).toBe(viewport.width - NOTICE_MARGIN);
          expect(shown.x).toBeGreaterThanOrEqual(main.x + NOTICE_MARGIN);
          expect(shown.width).toBeGreaterThan(NOTICE_WIDTH);
          if (width !== undefined) {
            expect(shown.width).toBe(width);
          }
        });
      });
    }
  },
);
