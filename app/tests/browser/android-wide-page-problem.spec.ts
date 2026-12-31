import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  holdControls,
  READER_MORE,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { colourUnder } from "./reader-paint.ts";

const WINDOWS = [
  { device: "a small tablet held upright", width: 600, height: 960 },
  { device: "a small tablet on its side", width: 960, height: 600 },
  { device: "a tablet held upright", width: 800, height: 1280 },
  { device: "a tablet on its side", width: 1280, height: 800 },
  { device: "a phone on its side", width: 800, height: 360 },
] as const;
const ICON = 48;
const SYSTEM_BAR = 24;
const ABOVE_THE_WORDS = 0.1;
const RESTING_TIMEOUT = 15_000;

function problem(page: Page): Locator {
  return page.getByRole("region", { name: "This page couldn’t be shown." });
}

function parts(page: Page): readonly Locator[] {
  return [
    problem(page).getByRole("status"),
    problem(page).getByRole("button", { name: "Try again" }),
    problem(page).getByRole("button", { name: "Next page" }),
  ];
}

async function provideSystemBars(page: Page): Promise<void> {
  await page.addInitScript(
    (inset) => {
      document.addEventListener("DOMContentLoaded", () => {
        const root = document.documentElement.style;
        root.setProperty("--system-inset-top", inset);
        root.setProperty("--system-inset-bottom", inset);
      });
    },
    `${String(SYSTEM_BAR)}px`,
  );
}

async function openFailing(page: Page): Promise<void> {
  await servePages(page, async (route, index) => {
    if (index === 0) {
      await route.abort();
      await new Promise(() => undefined);
    }
  });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(problem(page)).toBeVisible();
}

test.describe(
  "a page that can't be shown in a wide Android window",
  { tag: "@native" },
  () => {
    test.use({ backend: readerBackend(DEFAULT_BACKEND) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's page problem");
    });

    for (const { device, ...viewport } of WINDOWS) {
      test.describe(`on ${device}`, () => {
        test.use({ viewport });

        test("draws the phone's 48px icon with round 40px buttons", async ({
          page,
        }) => {
          await openFailing(page);

          await expect(
            problem(page).locator('[data-icon="image-off"]'),
          ).toHaveCSS("width", `${String(ICON)}px`);
          for (const name of ["Try again", "Next page"]) {
            const button = problem(page).getByRole("button", { name });
            await expect(button).toHaveCSS("height", "40px");
            await expect(button).toHaveCSS("font-size", "14px");
          }
        });

        test("shows no page behind it", async ({ page }) => {
          await openFailing(page);
          await expect(page.locator("[data-reader-resting-count]")).toBeVisible(
            { timeout: RESTING_TIMEOUT },
          );

          await expect(page.locator("[data-on-ground]")).toHaveCount(1);
          expect(await colourUnder(page, ABOVE_THE_WORDS)).toBe(
            await page
              .getByRole("main")
              .evaluate((reader) => getComputedStyle(reader).backgroundColor),
          );
        });

        for (const scale of [1, LARGEST_TEXT_SCALE]) {
          test(`keeps its words and buttons over the page count at ${String(scale)}x text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await provideSystemBars(page);
            await openFailing(page);
            const resting = page.locator("[data-reader-resting-count]");
            await expect(resting).toBeVisible({ timeout: RESTING_TIMEOUT });
            await settle(page.getByRole("main"));
            const count = await boxOf(resting);

            for (const part of parts(page)) {
              const box = await boxOf(part);
              expect(box.y).toBeGreaterThanOrEqual(SYSTEM_BAR);
              expect(box.y + box.height).toBeLessThanOrEqual(count.y);
            }
          });

          test(`keeps its words and buttons between the bars at ${String(scale)}x text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await provideSystemBars(page);
            await openFailing(page);
            await holdControls(page.getByRole("button", { name: READER_MORE }));
            await settle(page.getByRole("main"));
            const header = await boxOf(page.locator("main > header"));
            const panel = await boxOf(
              page.locator("main > div:has(input[type=range]) > div"),
            );

            for (const part of parts(page)) {
              const box = await boxOf(part);
              expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
              expect(box.y + box.height).toBeLessThanOrEqual(panel.y);
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
            }
          });
        }
      });
    }
  },
);
