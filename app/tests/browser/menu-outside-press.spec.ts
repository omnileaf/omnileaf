import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { boxOf, expect, test } from "./fixtures.ts";
import { onEachPlatformOf } from "./menu-platforms.ts";
import { pressesBehindOpenMenu } from "./presses-behind-menu.ts";
import { settleOnceAnswered } from "./screens.ts";

const DESKTOPS = ["linux", "macos", "windows"] as const;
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

async function touchWithAFinger(
  page: Page,
  locator: Locator,
  {
    finish,
    beforeFinish,
  }: {
    finish: "touchEnd" | "touchCancel";
    beforeFinish?: () => Promise<void>;
  },
): Promise<void> {
  const finger = await middleOf(locator);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [finger],
  });
  await beforeFinish?.();
  await devtools.send("Input.dispatchTouchEvent", {
    type: finish,
    touchPoints: [],
  });
  await devtools.detach();
}

function tapWithAFinger(page: Page, locator: Locator): Promise<void> {
  return touchWithAFinger(page, locator, { finish: "touchEnd" });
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

  test("closes More without scrolling when a finger drags over the Library covers", async ({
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

        await expect(page.getByRole("menu")).toHaveCount(0);
        expect(await pageScroll(page)).toBe(before);
      },
    );
  });

  for (const control of ["Order", "Close"]) {
    test(`dismisses only Sort by when tapping ${control} beneath the listbox`, async ({
      browser,
      browserName,
      hasTouch,
    }) => {
      await onEachPlatformOf(
        { browser, browserName, hasTouch },
        ["android"],
        async (page) => {
          await page.goto("/");
          await page.getByRole("button", { name: /^Sort and filter/u }).click();
          const sheet = page.getByRole("dialog", { name: "Sort and filter" });
          const sortBy = sheet.getByRole("combobox", { name: "Sort by" });
          const listbox = page.getByRole("listbox", { name: "Sort by" });
          const order = sheet.getByRole("button", { name: /^Order:/u });
          const initialOrder = await order.getAttribute("aria-label");
          expect(initialOrder).toBeTruthy();
          const target =
            control === "Order"
              ? order
              : sheet.getByRole("button", { name: "Close", exact: true });
          await sortBy.click();
          await expect(listbox).toBeVisible();

          await touchWithAFinger(page, target, {
            finish: "touchEnd",
            beforeFinish: () => expect(listbox).toHaveCount(0),
          });

          await expect(sheet).toBeVisible();
          expect(await order.getAttribute("aria-label")).toBe(initialOrder);
          await expect(sortBy).toBeFocused();

          await tapWithAFinger(page, target);
          if (control === "Close") {
            await expect(sheet).toHaveCount(0);
          } else {
            await expect
              .poll(() => order.getAttribute("aria-label"))
              .not.toBe(initialOrder);
          }
        },
      );
    });
  }

  test("shields the sheet behind the open Sort by listbox in the screen check", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["android"],
      async (page) => {
        await page.goto("/");
        await page.getByRole("button", { name: /^Sort and filter/u }).click();
        const sheet = page.getByRole("dialog", { name: "Sort and filter" });
        await sheet.getByRole("combobox", { name: "Sort by" }).click();
        const listbox = page.getByRole("listbox", { name: "Sort by" });
        await expect(listbox).toBeVisible();
        await settleOnceAnswered(page);

        expect(await pressesBehindOpenMenu(page)).toEqual([]);

        const { x, y, width } = await boxOf(sheet);
        await page.touchscreen.tap(x + width / 2, y / 2);
        await expect(listbox).toHaveCount(0);
        await expect(sheet).toBeVisible();
      },
    );
  });

  test("clears an interrupted Android touch on the menu shield", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["android"],
      async (page) => {
        await page.goto("/");
        await tapWithAFinger(
          page,
          page.getByRole("button", {
            name: "More for the library",
            exact: true,
          }),
        );
        await expect(page.getByRole("menu")).toBeVisible();

        await touchWithAFinger(page, firstCover(page), {
          finish: "touchCancel",
        });

        await expect(
          page.locator("[data-menu-shield][data-pressed]"),
        ).toHaveCount(0);
        expect(page.url()).toMatch(/\/$/u);
      },
    );
  });

  test("dismisses More categories on a right-click without opening a cover menu", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["windows"],
      async (page) => {
        await page.goto("/");
        const more = page.getByRole("button", {
          name: "More categories",
          exact: true,
        });
        await more.click();
        await expect(page.getByRole("menu")).toBeVisible();
        const cover = firstCover(page);
        const { x, y } = await middleOf(cover);

        await page.mouse.click(x, y, { button: "right" });

        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect(more).toBeFocused();

        await cover.click({ button: "right" });
        await expect(
          page.getByRole("menu", { name: /^More for Sample Series/u }),
        ).toBeVisible();
      },
    );
  });

  test("keeps a held Windows press off the cover after the menu finishes fading", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["windows"],
      async (page) => {
        await page.goto("/");
        const cover = firstCover(page);
        const { x, y } = await middleOf(cover);
        await cover.evaluate((link) => {
          link.addEventListener("pointerup", () => {
            link.setAttribute("data-got-release", "");
          });
        });
        await page
          .getByRole("button", { name: "More categories", exact: true })
          .click();
        const menu = page.getByRole("menu", { includeHidden: true });
        await expect(menu).toBeVisible();

        await page.mouse.move(x, y);
        await page.mouse.down();
        await expect(menu).toHaveCount(0);
        await page.mouse.up();

        await expect(cover).not.toHaveAttribute("data-got-release");
        expect(page.url()).toMatch(/\/$/u);
        await clickWithTheMouse(page, cover);
        await expect(page).toHaveURL(/\/series\//u);
      },
    );
  });

  test("opens the first cover clicked after the mouse was released in another document", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["linux"],
      async (page) => {
        await page.goto("/");
        const other = await page.context().newPage();
        await page.bringToFront();
        const covers = page
          .getByRole("list", { name: "Series" })
          .getByRole("link");
        await covers.nth(1).click({ button: "right" });
        const shield = page.locator("[data-menu-shield]").last();
        const pointerId = shield.evaluate(
          (el: HTMLDivElement) =>
            new Promise<number>((resolve) => {
              el.addEventListener(
                "pointerdown",
                (e) => {
                  resolve(e.pointerId);
                },
                {
                  capture: true,
                  once: true,
                },
              );
            }),
        );
        const { x, y } = await middleOf(covers.first());
        await page.mouse.move(x, y);
        await page.mouse.down();
        await expect(page.getByRole("menu")).toHaveCount(0);
        await other.bringToFront();
        await other.mouse.up();
        await page.bringToFront();
        await shield.dispatchEvent("pointermove", {
          pointerId: await pointerId,
          pointerType: "mouse",
          buttons: 0,
        });
        await expect(
          page.locator("[data-menu-shield][data-pressed]"),
        ).toHaveCount(0);
        await page.mouse.click(x, y);
        await expect(page).toHaveURL(/\/series\//u);
      },
    );
  });

  test("activates a cover on a fresh Windows click during the menu fade", async ({
    browser,
    browserName,
    hasTouch,
  }) => {
    await onEachPlatformOf(
      { browser, browserName, hasTouch },
      ["windows"],
      async (page) => {
        await page.goto("/");
        await page.evaluate(() => {
          document.documentElement.dataset.systemMotion = "kept";
        });
        await page.addStyleTag({
          content: '[role="menu"] { transition-duration: 10s !important; }',
        });
        const cover = firstCover(page);
        await page
          .getByRole("button", { name: "More categories", exact: true })
          .click();
        await expect(page.getByRole("menu")).toBeVisible();

        await clickWithTheMouse(page, cover);

        await expect(
          page.getByRole("menu", { includeHidden: true }),
        ).toHaveAttribute("data-state", "closed");
        expect(page.url()).toMatch(/\/$/u);
        await clickWithTheMouse(page, cover);
        await expect(page).toHaveURL(/\/series\//u);
      },
    );
  });

  for (const platform of DESKTOPS) {
    test(`closes a cover's right-click menu before the next press opens a series on ${platform}`, async ({
      browser,
      browserName,
      hasTouch,
    }) => {
      await onEachPlatformOf(
        { browser, browserName, hasTouch },
        [platform],
        async (page) => {
          await page.goto("/");
          const covers = page
            .getByRole("list", { name: "Series" })
            .getByRole("link");
          await covers.nth(1).click({ button: "right" });
          await expect(page.getByRole("menu")).toBeVisible();

          await onlyClosesTheMenu(page, clickWithTheMouse, covers.first(), {
            opensTo: /\/series\//u,
            opensWith:
              platform === "macos"
                ? doubleClickWithTheMouse
                : clickWithTheMouse,
          });
        },
      );
    });

    test(`closes the series' sort menu before the next click opens a book on ${platform}`, async ({
      browser,
      browserName,
      hasTouch,
    }) => {
      await onEachPlatformOf(
        { browser, browserName, hasTouch },
        [platform],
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
  }
});
