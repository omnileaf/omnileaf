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

const RESTING_MOUSE_REPORT_MS = 300;

/** WebKit reports a move of a mouse at rest 100 ms after what lies under it scrolls. */
async function pressAndHearTheRestingMouse(
  menu: Locator,
  key: string,
): Promise<void> {
  const reported = menu.evaluate(
    (element, limit) =>
      new Promise<void>((resolve) => {
        element.addEventListener(
          "pointermove",
          () => {
            requestAnimationFrame(() => {
              resolve();
            });
          },
          { once: true, capture: true },
        );
        setTimeout(resolve, limit);
      }),
    RESTING_MOUSE_REPORT_MS,
  );
  await menu.page().keyboard.press(key);
  await reported;
}

async function expectKeysToWinOverARestingMouse(menu: Locator): Promise<void> {
  const page = menu.page();
  const items = menu.locator("[role=menuitem]:not([data-disabled])");
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  await expectInside(items.first(), menu);
  const resting = await boxOf(items.nth(1));
  await page.mouse.move(resting.x + 20, resting.y + resting.height / 2);
  await expect(items.nth(1)).toBeFocused();
  const count = await items.count();
  for (let index = 2; index < count; index += 1) {
    await pressAndHearTheRestingMouse(menu, "ArrowDown");
    await expect(items.nth(index)).toBeFocused();
  }
  await expectInside(items.last(), menu);
  await page.mouse.move(resting.x + 24, resting.y + resting.height / 2);
  await expect(items.last()).not.toBeFocused();
}

function widthLeftFor(item: Locator): Promise<number> {
  return item.evaluate((element) => {
    const menu = element.closest("[role=menu]");
    if (menu === null) {
      throw new Error("the item is outside a menu");
    }
    const room = getComputedStyle(menu);
    const own = getComputedStyle(element);
    return [
      room.borderLeftWidth,
      room.paddingLeft,
      own.marginLeft,
      own.marginRight,
      room.paddingRight,
      room.borderRightWidth,
    ].reduce(
      (left, edge) => left - Number.parseFloat(edge),
      menu.getBoundingClientRect().width,
    );
  });
}

/** Checks a menu longer than its window: it stays in the window, its items keep its whole width, and the arrow keys bring each one into it. */
async function expectToScrollInsideItself(menu: Locator): Promise<void> {
  const page = menu.page();
  const { y, height } = await boxOf(menu);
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
    const { width } = await boxOf(item);
    expect(Math.abs(width - (await widthLeftFor(item)))).toBeLessThan(
      PART_PIXEL,
    );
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

        const menu = await openMenu(page);
        await expectToScrollInsideItself(menu);
        await expectKeysToWinOverARestingMouse(menu);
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

        const menu = await openMenu(page);
        await expectToScrollInsideItself(menu);
        await expectKeysToWinOverARestingMouse(menu);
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
