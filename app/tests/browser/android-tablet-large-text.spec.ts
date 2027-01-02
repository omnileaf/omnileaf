import type { Page } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { brokenWords } from "./broken-words.ts";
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
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";
import { isCut, linesOf, overlappingLines } from "./text-lines.ts";

const SIDEWAYS = { width: 1280, height: 800 };
const SMALL_SIDEWAYS = { width: 1180, height: 740 };
const UPRIGHT = { width: 820, height: 1180 };
const LARGE = 1.5;
const LARGEST = 2;
const SCALES = [1, LARGE, LARGEST];
const CHAPTERS = `/series/${sampleSeriesId(20)}`;
const VOLUMES = `/series/${sampleSeriesId(4)}`;
const BOOK = `/read/${sampleBookId(4, 3)}`;
const PHONE_ON_ITS_SIDE = { width: 800, height: 360 };
const EVERY_KIND = [
  ...volumes(1, 2),
  ...chapters(13, 14),
  { kind: "special", title: "Summer Short" } as const,
];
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

          test("keeps a chapter's name, pages and progress apart", async ({
            page,
          }) => {
            await openAt(page, CHAPTERS, scale);
            const row = page
              .getByRole("list", { name: "Books" })
              .getByRole("listitem")
              .filter({ has: page.getByRole("link") })
              .first();
            await row.scrollIntoViewIfNeeded();
            const name = row.getByText(/^Chapter \d+$/u);

            await expect(row).toContainText(/Page \d+ of \d+/u);
            expect(await overlappingLines(row)).toEqual([]);
            expect(await isCut(name)).toBe(false);
            expect(await linesOf(name)).toHaveLength(1);
          });
        });
      }
    }

    for (const viewport of [
      SIDEWAYS,
      SMALL_SIDEWAYS,
      UPRIGHT,
      PHONE_ON_ITS_SIDE,
    ]) {
      for (const scale of SCALES) {
        test.describe(`three kinds of book ${String(viewport.width)}px wide at ${String(scale)}`, () => {
          test.use({
            viewport,
            backend: new SectionShelf(EVERY_KIND).backend(),
          });

          test("shares the column equally between whole labels", async ({
            page,
          }) => {
            await openAt(page, `/series/${SERIES_ID}`, scale);
            const list = page.getByRole("tablist", { name: "Kinds of book" });
            const tabs = list.getByRole("tab");
            await expect(tabs).toHaveCount(3);
            const [row, grid, ...boxes] = await Promise.all([
              boxOf(list),
              boxOf(page.getByRole("list", { name: "Volumes" })),
              ...[0, 1, 2].map((index) => boxOf(tabs.nth(index))),
            ]);

            expect(row.x).toBeCloseTo(grid.x, 0);
            expect(row.width).toBeCloseTo(grid.width, 0);
            for (const box of boxes) {
              expect(box.width).toBeCloseTo(row.width / 3, 0);
              expect(box.y).toBe(row.y);
            }
            for (const tab of await tabs.all()) {
              expect(await isCut(tab)).toBe(false);
              expect(await brokenWords(tab)).toEqual([]);
            }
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
        test.use({ viewport, backend: sampleLibraryOn("android") });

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
