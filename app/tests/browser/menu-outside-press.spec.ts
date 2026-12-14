import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { boxOf, expect, test } from "./fixtures.ts";
import { onEachPlatformOf } from "./menu-platforms.ts";

const DESKTOPS: readonly Platform[] = ["linux", "macos", "windows"];
const SERIES_PAGE = `/series/${sampleSeriesId(4)}`;
const DRAG_PX = 240;
const DRAG_STEPS = 8;

declare global {
  interface Window {
    clicksOnLinks?: number;
  }
}

async function countClicksOnLinks(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.clicksOnLinks = 0;
    window.addEventListener(
      "click",
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest("a[href]") !== null
        ) {
          window.clicksOnLinks = (window.clicksOnLinks ?? 0) + 1;
        }
      },
      { capture: true },
    );
  });
}

function clicksOnLinks(page: Page): Promise<number> {
  return page.evaluate(() => window.clicksOnLinks ?? 0);
}

async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await boxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function tapWithAFinger(page: Page, locator: Locator): Promise<void> {
  const finger = await middleOf(locator);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [finger],
  });
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await devtools.detach();
}

async function dragAFingerUp(page: Page, locator: Locator): Promise<void> {
  const start = await middleOf(locator);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  });
  for (let step = 1; step <= DRAG_STEPS; step += 1) {
    await devtools.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: start.x, y: start.y - (DRAG_PX * step) / DRAG_STEPS }],
    });
  }
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await devtools.detach();
}

function pageScroll(page: Page): Promise<number> {
  return page
    .getByRole("main")
    .evaluate(
      (main) =>
        main.scrollTop + (main.ownerDocument.scrollingElement?.scrollTop ?? 0),
    );
}

async function clickWithTheMouse(page: Page, locator: Locator): Promise<void> {
  const pointer = await middleOf(locator);
  await page.mouse.click(pointer.x, pointer.y);
}

async function doubleClickWithTheMouse(
  page: Page,
  locator: Locator,
): Promise<void> {
  const pointer = await middleOf(locator);
  await page.mouse.dblclick(pointer.x, pointer.y);
}

function firstCover(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("link").first();
}

type Press = (page: Page, locator: Locator) => Promise<void>;

async function onlyClosesTheMenu(
  page: Page,
  press: Press,
  target: Locator,
  { opensTo, opensWith = press }: { opensTo: RegExp; opensWith?: Press },
): Promise<void> {
  const address = page.url();
  await countClicksOnLinks(page);

  await press(page, target);

  await expect(page.getByRole("menu")).toHaveCount(0);
  expect(await clicksOnLinks(page)).toBe(0);
  expect(page.url()).toBe(address);

  await opensWith(page, target);

  await expect(page).toHaveURL(opensTo);
}

test.describe("a press outside an open menu", { tag: "@native" }, () => {
  test("closes the Library's More with a tap on a cover and opens that series only on the next tap", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["android"],
      async (page) => {
        await page.goto("/");
        await expect(firstCover(page)).toBeVisible();
        await tapWithAFinger(
          page,
          page.getByRole("button", {
            name: "More for the library",
            exact: true,
          }),
        );
        await expect(page.getByRole("menu")).toBeVisible();

        await onlyClosesTheMenu(page, tapWithAFinger, firstCover(page), {
          opensTo: /\/series\//u,
        });
      },
    );
  });

  test("keeps the Library still under a finger dragged over the covers while its More is open", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["android"],
      async (page) => {
        await page.goto("/");
        await expect(firstCover(page)).toBeVisible();
        await tapWithAFinger(
          page,
          page.getByRole("button", {
            name: "More for the library",
            exact: true,
          }),
        );
        await expect(page.getByRole("menu")).toBeVisible();
        const before = await pageScroll(page);

        await dragAFingerUp(page, firstCover(page));

        expect(await pageScroll(page)).toBe(before);
      },
    );
  });

  test("closes a cover's right-click menu with a click on a cover and opens that series only on the next click", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      DESKTOPS,
      async (page, platform) => {
        await page.goto("/");
        const covers = page
          .getByRole("list", { name: "Series" })
          .getByRole("link");
        await covers.nth(1).click({ button: "right" });
        await expect(page.getByRole("menu")).toBeVisible();

        await onlyClosesTheMenu(page, clickWithTheMouse, covers.first(), {
          opensTo: /\/series\//u,
          opensWith:
            platform === "macos" ? doubleClickWithTheMouse : clickWithTheMouse,
        });
      },
    );
  });

  test("closes the series' sort menu with a click on a book row and opens that book only on the next click", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      DESKTOPS,
      async (page) => {
        await page.goto(SERIES_PAGE);
        const row = page
          .getByRole("main")
          .getByRole("link", { name: /^Volume 1\b/u })
          .first();
        await expect(row).toBeVisible();
        await page
          .getByRole("main")
          .getByRole("button", { name: "Sort: In order", exact: true })
          .first()
          .click();
        await expect(page.getByRole("menu")).toBeVisible();

        await onlyClosesTheMenu(page, clickWithTheMouse, row, {
          opensTo: /\/read\//u,
        });
      },
    );
  });
});
