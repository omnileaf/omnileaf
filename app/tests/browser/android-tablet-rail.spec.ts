import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };
import english from "../../messages/en.json" with { type: "json" };
import {
  type Box,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const LANGUAGES = [
  ["en", english],
  ["en-XA", pseudo],
] as const;
const DEFAULT_TEXT_SCALE = 1;
const TEXT_SCALES = [DEFAULT_TEXT_SCALE, 1.3, LARGEST_TEXT_SCALE] as const;
const UPRIGHT = [
  { width: 600, height: 960 },
  { width: 820, height: 1180 },
  { width: 839, height: 1200 },
] as const;
const LARGE_UPRIGHT = { width: 900, height: 1400 };
const PHONE_ON_ITS_SIDE = { width: 740, height: 360 };
const ABOVE_THE_KEYBOARD = 560;
const RAIL = 88;
const WIDE_BAR = 232;
const RAIL_PADDING = 17;
const MOST_OF_THE_WINDOW = 0.2;
const SUBPIXEL = 0.5;

type Messages = (typeof LANGUAGES)[number][1];

function rail(page: Page): Locator {
  return page.locator("[data-app-navigation]");
}

function namesIn(messages: Messages): string[] {
  return [
    messages.library_title,
    messages.browse_title,
    messages.history_title,
    messages.settings_title,
  ];
}

async function openLibrary(
  page: Page,
  scale: number,
  language: string,
): Promise<void> {
  await setTextScale(page, scale);
  await page.addInitScript((chosen) => {
    localStorage.setItem("omnileaf.language", chosen);
  }, language);
  await page.goto("/");
  await expect(rail(page)).toBeVisible();
  await settle(rail(page));
}

interface NameDrawn {
  readonly words: Box;
  readonly lines: number;
  readonly cut: boolean;
}

function drawnName(label: Locator): Promise<NameDrawn> {
  return label.evaluate((element, tolerance) => {
    const text = [...element.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE,
    );
    if (text === undefined) {
      throw new Error("the tab has no name");
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    const { x, y, width, height } = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return {
      words: { x, y, width, height },
      lines: new Set([...range.getClientRects()].map(({ top }) => top)).size,
      cut:
        element.scrollWidth > element.clientWidth ||
        width > box.width + tolerance,
    };
  }, SUBPIXEL);
}

function middleOf({ x, width }: Box): number {
  return x + width / 2;
}

test.describe(
  "the side bar of an upright Android tablet",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("android") });
    test.beforeEach(({ browserName }) => {
      test.skip(browserName !== "chromium", "Android's web view is Chromium");
    });

    for (const viewport of UPRIGHT) {
      test.describe(`${String(viewport.width)}px wide`, () => {
        test.use({ viewport });

        for (const scale of TEXT_SCALES) {
          for (const [language, messages] of LANGUAGES) {
            test(`shows every name whole under its icon at ${String(scale)}x text in ${language}`, async ({
              page,
            }) => {
              await openLibrary(page, scale, language);

              const bar = await boxOf(rail(page));
              let widestName = 0;
              for (const name of namesIn(messages)) {
                const label = rail(page).getByText(name, { exact: true });
                const { words, lines, cut } = await drawnName(label);
                const pill = await boxOf(
                  rail(page)
                    .getByRole("link", { name })
                    .locator('[data-slot="navigation-pill"]'),
                );
                widestName = Math.max(widestName, words.width);

                expect(cut, name).toBe(false);
                expect(lines, name).toBe(1);
                expect(
                  Math.abs(middleOf(pill) - middleOf(words)),
                  name,
                ).toBeLessThanOrEqual(SUBPIXEL);
                expect(words.x, name).toBeGreaterThanOrEqual(bar.x);
                expect(words.x + words.width, name).toBeLessThanOrEqual(
                  bar.x + bar.width,
                );
              }
              expect(bar.width).toBeLessThanOrEqual(
                Math.max(
                  RAIL,
                  viewport.width * MOST_OF_THE_WINDOW,
                  widestName * 1.1 + RAIL_PADDING,
                ),
              );
            });
          }
        }

        test("keeps its width at the default text size", async ({ page }) => {
          await openLibrary(page, DEFAULT_TEXT_SCALE, "en");

          expect((await boxOf(rail(page))).width).toBe(RAIL);
        });

        test("keeps its width as another section is chosen", async ({
          page,
        }) => {
          await openLibrary(page, LARGEST_TEXT_SCALE, "en");
          const before = await boxOf(rail(page));

          await rail(page)
            .getByRole("link", { name: english.settings_title })
            .click();
          await expect(
            page.getByRole("heading", { level: 1, name: "Settings" }),
          ).toBeVisible();
          await settle(rail(page));

          expect(await boxOf(rail(page))).toEqual(before);
        });

        test("breaks a long name between its words once the bar has a fifth of the window", async ({
          page,
        }) => {
          await openLibrary(page, LARGEST_TEXT_SCALE, "en");
          const label = rail(page).getByText(english.history_title, {
            exact: true,
          });
          await label.evaluate((element) => {
            const name = "Read this past week";
            element.dataset.label = name;
            const [text] = element.childNodes;
            if (text !== undefined) {
              text.textContent = name;
            }
          });

          const renamed = rail(page).getByText("Read this past week");
          const { lines, cut } = await drawnName(renamed);
          const bar = await boxOf(rail(page));

          expect(cut).toBe(false);
          expect(lines).toBeGreaterThan(1);
          expect(bar.width).toBeLessThanOrEqual(
            viewport.width * MOST_OF_THE_WINDOW + SUBPIXEL,
          );
        });
      });
    }

    for (const [language, messages] of LANGUAGES) {
      test(`shows every name whole beside its icon on a large tablet in the largest text in ${language}`, async ({
        page,
      }) => {
        await page.setViewportSize(LARGE_UPRIGHT);
        await openLibrary(page, LARGEST_TEXT_SCALE, language);

        for (const name of namesIn(messages)) {
          const label = rail(page).getByText(name, { exact: true });
          const { lines, cut } = await drawnName(label);

          expect(cut, name).toBe(false);
          expect(lines, name).toBe(1);
        }
      });
    }

    test("keeps its width on a large tablet in English", async ({ page }) => {
      await page.setViewportSize(LARGE_UPRIGHT);
      await openLibrary(page, LARGEST_TEXT_SCALE, "en");

      expect((await boxOf(rail(page))).width).toBe(WIDE_BAR);
    });

    test("keeps its width while the keyboard shortens the page", async ({
      page,
    }) => {
      const session = await page.context().newCDPSession(page);
      const [{ width, height }] = UPRIGHT;
      await openLibrary(page, LARGEST_TEXT_SCALE, "en");
      await session.send("Emulation.setDeviceMetricsOverride", {
        width,
        height: ABOVE_THE_KEYBOARD,
        screenWidth: width,
        screenHeight: height,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await expect
        .poll(() => page.evaluate(() => innerHeight))
        .toBe(ABOVE_THE_KEYBOARD);

      expect((await boxOf(rail(page))).width).toBeGreaterThan(RAIL);
    });

    test("keeps its width on a phone held on its side", async ({ page }) => {
      await page.setViewportSize(PHONE_ON_ITS_SIDE);
      await openLibrary(page, LARGEST_TEXT_SCALE, "en");

      expect((await boxOf(rail(page))).width).toBe(RAIL);
    });
  },
);

test.describe("the side bar of a Linux tablet", () => {
  test.use({ backend: sampleLibraryOn("linux"), viewport: UPRIGHT[1] });

  test("keeps its width in the largest text", async ({ page, hasTouch }) => {
    test.skip(!hasTouch, "a mouse folds the bar to its icons");
    await openLibrary(page, LARGEST_TEXT_SCALE, "en");

    expect((await boxOf(rail(page))).width).toBe(RAIL);
  });
});
