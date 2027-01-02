import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  openLongStrip,
  pressControl,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

const SIDEWAYS_AND_WIDER = [
  { device: "a phone on its side", viewport: { width: 740, height: 360 } },
  {
    device: "a longer phone on its side",
    viewport: { width: 844, height: 390 },
  },
  { device: "a tablet", viewport: { width: 820, height: 1180 } },
  { device: "a tablet on its side", viewport: { width: 1180, height: 820 } },
] as const;

const settings = (page: Page): Locator =>
  page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));

async function openPagedBook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await showReadingSettingsTab(page, "Page");
}

interface LightRow {
  readonly name: string;
  readonly brokenWords: readonly string[];
  readonly isSliderBelow: boolean;
  readonly nameWidth: number;
}

/** Reads each slider of the light with the words of its name that a line break splits. */
async function lightRows(page: Page): Promise<LightRow[]> {
  const names = settings(page).getByText(/^(Brightness|Warmth)$/);
  await names.last().scrollIntoViewIfNeeded();
  const rows: LightRow[] = [];
  for (const label of await names.all()) {
    const { name, brokenWords, bottom } = await label.evaluate((element) => {
      const text = element.firstChild;
      const name = element.textContent.trim();
      if (!(text instanceof Text)) {
        throw new Error("the row names its slider with no text");
      }
      const broken = [...text.data.matchAll(/\S+/gu)].filter((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const tops = [...range.getClientRects()].map(({ top }) => top);
        return new Set(tops).size > 1;
      });
      const range = document.createRange();
      range.selectNodeContents(text);
      return {
        name,
        brokenWords: broken.map(([word]) => word),
        bottom: range.getBoundingClientRect().bottom,
      };
    });
    const slider = await boxOf(
      settings(page).getByRole("slider", { name, exact: true }),
    );
    rows.push({
      name,
      brokenWords,
      isSliderBelow: slider.y + slider.height / 2 > bottom,
      nameWidth: (await boxOf(label.locator(".."))).width,
    });
  }
  return rows;
}

test.describe(
  "the light's rows in reading settings",
  { tag: "@native" },
  () => {
    for (const { book, backend, open } of [
      {
        book: "a long strip",
        backend: tallStripBackend(DEFAULT_BACKEND),
        open: openLongStrip,
      },
      {
        book: "a book of pages",
        backend: readerBackend(DEFAULT_BACKEND, NOT_STARTED),
        open: openPagedBook,
      },
    ]) {
      test.describe(`for ${book}`, () => {
        test.use({ backend });

        const expectWholeNames = async (page: Page): Promise<LightRow[]> => {
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await open(page);
          await openSettings(page);
          const rows = await lightRows(page);
          expect(rows.map(({ name }) => name)).toEqual([
            "Brightness",
            "Warmth",
          ]);
          expect(rows.flatMap(({ brokenWords }) => brokenWords)).toEqual([]);
          for (const { nameWidth } of rows) {
            expect(nameWidth).toBeCloseTo(rows[0]?.nameWidth ?? 0, 1);
          }
          return rows;
        };

        test("keep their names whole at the largest text", async ({ page }) => {
          await expectWholeNames(page);
        });

        for (const { device, viewport } of SIDEWAYS_AND_WIDER) {
          test.describe(`on ${device}`, () => {
            test.use({ viewport });

            test("keep their names whole at the largest text, both sliders in the same place", async ({
              page,
              platform,
            }) => {
              test.skip(platform !== "android", "Android's panel");

              const rows = await expectWholeNames(page);

              expect(rows[0]?.isSliderBelow).toBe(rows[1]?.isSliderBelow);
            });

            test("keep their sliders beside their names at the usual text", async ({
              page,
              platform,
            }) => {
              test.skip(platform !== "android", "Android's panel");
              await open(page);
              await openSettings(page);

              for (const { isSliderBelow } of await lightRows(page)) {
                expect(isSliderBelow).toBe(false);
              }
            });
          });
        }
      });
    }
  },
);
