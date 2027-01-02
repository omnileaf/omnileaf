import type { Locator, Page } from "@playwright/test";

import { expect, fakeAppInfo, framesPassed, test } from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const BOOKS = 200;
const FOCUSED_ROW = 90;
const HEADING_ROWS = 1;
const WINDOW = { width: 1280, height: 800 } as const;
const SCROLLING_KEYS = [
  { key: "ArrowDown", presses: 40 },
  { key: "ArrowUp", presses: 40 },
  { key: "PageDown", presses: 3 },
  { key: "PageUp", presses: 3 },
  { key: "End", presses: 1 },
  { key: "Home", presses: 1 },
] as const;

function focusedRow(page: Page): Locator {
  return page.locator(`tr[aria-rowindex="${String(FOCUSED_ROW)}"]`);
}

function tick(page: Page): Locator {
  return focusedRow(page).getByRole("checkbox");
}

async function focusHalfwayDown(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  const main = page.getByRole("main");
  const table = page.getByRole("table", { name: "Books" });
  await expect(table.getByRole("row").nth(1)).toBeVisible();
  await expect
    .poll(async () => {
      await main.evaluate((screen) => {
        screen.scrollTo({ top: screen.scrollHeight });
      });
      await framesPassed(page);
      return table.getAttribute("aria-rowcount");
    })
    .toBe(String(BOOKS + HEADING_ROWS));
  await table.locator("tbody").evaluate(
    (body, share) => {
      const { top, height } = body.getBoundingClientRect();
      const main = body.closest("main");
      main?.scrollBy({ top: top + height * share - window.innerHeight / 2 });
    },
    FOCUSED_ROW / (BOOKS + HEADING_ROWS),
  );
  await framesPassed(page);
  await tick(page).focus();
}

for (const platform of ["linux", "macos", "windows"] as const) {
  test.describe(`a long table of books on ${platform}`, () => {
    const shelf = new FakeShelf(
      Array.from({ length: BOOKS }, () => ({ state: "read" }) as const),
    );
    test.use({
      platform,
      viewport: WINDOW,
      backend: { ...shelf.backend(), appInfo: () => fakeAppInfo(platform) },
    });

    for (const { key, presses } of SCROLLING_KEYS) {
      test(`scrolls on with ${key} past the focused book, which Tab then goes on from`, async ({
        page,
      }) => {
        await focusHalfwayDown(page);

        for (let pressed = 0; pressed < presses; pressed += 1) {
          await page.keyboard.press(key);
          await framesPassed(page);
        }

        await expect
          .poll(async () => {
            const box = await tick(page).boundingBox();
            return box === null
              ? 0
              : Math.abs(box.y + box.height / 2 - WINDOW.height / 2);
          })
          .toBeGreaterThan(WINDOW.height);
        await expect(tick(page)).toBeFocused();

        await page.keyboard.press("Tab");

        await expect(focusedRow(page).locator(":focus")).toBeInViewport();
      });
    }
  });
}
