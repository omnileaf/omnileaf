import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { boxOf, expect, settle, test, viewportOf } from "./fixtures.ts";
import { onEachPlatformOf } from "./menu-platforms.ts";

const SHORT_WINDOW = { width: 1280, height: 300 };
const SHORTEST_WINDOW = { width: 1280, height: 200 };
const SPLIT_SCREEN = { width: 426, height: 240 };
const SCREEN_EDGE_GAP = 8;
const PART_PIXEL = 1;
const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
const PHONES: readonly Platform[] = ["android", "ios"];
const SERIES_PAGE = `/series/${sampleSeriesId(4)}`;

async function openMenu(page: Page): Promise<Locator> {
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await settle(menu);
  return menu;
}

async function expectInside(item: Locator, menu: Locator): Promise<void> {
  const room = await boxOf(menu);
  await expect
    .poll(async () => {
      const { y, height } = await boxOf(item);
      return (
        y >= room.y - PART_PIXEL &&
        y + height <= room.y + room.height + PART_PIXEL
      );
    })
    .toBe(true);
}

/** Checks a menu longer than its window: it stays in the window, its items keep its whole width, and the arrow keys bring each one into it. */
async function expectToScrollInsideItself(menu: Locator): Promise<void> {
  const page = menu.page();
  const { y, height, width } = await boxOf(menu);
  expect(y).toBeGreaterThanOrEqual(SCREEN_EDGE_GAP - PART_PIXEL);
  expect(y + height).toBeLessThanOrEqual(
    viewportOf(page).height - SCREEN_EDGE_GAP + PART_PIXEL,
  );
  const room = await menu.evaluate((element) => ({
    hidden: element.scrollHeight - element.clientHeight,
    beside: element.scrollWidth - element.clientWidth,
  }));
  expect(room.hidden).toBeGreaterThan(0);
  expect(room.beside).toBe(0);

  const items = menu.locator("[role=menuitem]:not([data-disabled])");
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  await expectInside(items.last(), menu);
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  await expectInside(items.first(), menu);
  const count = await items.count();
  for (let index = 1; index < count; index += 1) {
    await page.keyboard.press("ArrowDown");
    await expectInside(page.locator("[role=menuitem]:focus"), menu);
  }
  for (const item of [items.first(), items.last()]) {
    await item.scrollIntoViewIfNeeded();
    await item.click({ trial: true });
    expect(Math.round((await boxOf(item)).width)).toBeGreaterThan(width - 16);
  }
}

test.describe("a menu longer than its window", () => {
  test("scrolls inside itself when opened by a right-click", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      DESKTOPS,
      async (page) => {
        await page.goto("/");
        const cover = page
          .getByRole("list", { name: "Series" })
          .getByRole("link")
          .first();
        await cover.click({ button: "right", position: { x: 20, y: 20 } });

        await expectToScrollInsideItself(await openMenu(page));
      },
      { viewport: SHORTEST_WINDOW },
    );
  });

  test("scrolls inside itself when opened by its button", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["windows"],
      async (page) => {
        await page.goto(SERIES_PAGE);
        await page
          .getByRole("button", { name: "More for Volume 1", exact: true })
          .click();

        await expectToScrollInsideItself(await openMenu(page));
      },
      { viewport: SHORT_WINDOW },
    );
  });

  test(
    "scrolls inside itself on a phone sharing its screen",
    { tag: "@native" },
    async ({ browser, browserName, hasTouch }) => {
      await onEachPlatformOf(
        { browser, browserName, hasTouch },
        PHONES,
        async (page) => {
          await page.goto(SERIES_PAGE);
          await page
            .getByRole("button", { name: /^More for Sample Series 04/ })
            .first()
            .click();

          await expectToScrollInsideItself(await openMenu(page));
        },
        { viewport: SPLIT_SCREEN },
      );
    },
  );
});
