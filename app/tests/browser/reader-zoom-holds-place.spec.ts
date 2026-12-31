import type { Locator, Page } from "@playwright/test";

import type { ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import { hideKeyboard, showKeyboard } from "./android-keyboard.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import { openJump } from "./jump-to-page.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  pageGrownBack,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";

const UPRIGHT = { width: 426, height: 952 };
const UPRIGHT_WITH_KEYBOARD = { width: 426, height: 578 };
const UPRIGHT_SPLIT_SCREEN = { width: 426, height: 470 };
const TURNED = { width: 952, height: 426 };
const TURNED_SPLIT_SCREEN = { width: 470, height: 426 };
const NEAR_SHARE = 0.004;
const RESTING_SHARE = 0.5;
const PAST_DOUBLE_TAP_MS = 400;

type Window = typeof UPRIGHT;

interface Shares {
  readonly across: number;
  readonly down: number;
}

test.use({
  backend: { ...DEFAULT_BACKEND, openBook: () => readerBook(NOT_STARTED) },
});

function reader(page: Page): Locator {
  return page.locator("[data-shown-page]");
}

function artwork(page: Page, number: number): Locator {
  return page.locator(
    `[data-shown-page] img[alt="Page ${String(number)}"][data-decoded]`,
  );
}

async function openReader(
  page: Page,
  look: object = {},
  direction: ReadingDirection = "leftToRight",
): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: direction,
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({
      layout: "one",
      ...INSTANT_TURNS,
      ...look,
    }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(artwork(page, 1)).toBeVisible();
}

/** Where the middle of the reader falls on a page, as shares of the page from its top left. */
async function middleOn(page: Page, number: number): Promise<Shares> {
  const view = await boxOf(reader(page));
  const picture = await boxOf(artwork(page, number));
  return {
    across: (view.x + view.width / 2 - picture.x) / picture.width,
    down: (view.y + view.height / 2 - picture.y) / picture.height,
  };
}

async function expectMiddle(
  page: Page,
  number: number,
  wanted: Shares,
): Promise<void> {
  await framesPassed(page);
  await expect(async () => {
    const found = await middleOn(page, number);
    for (const [axis, share] of Object.entries(wanted)) {
      const gap = Math.abs(found[axis as keyof Shares] - share);
      expect(gap, `${axis} from ${String(share)}`).toBeLessThan(NEAR_SHARE);
    }
  }).toPass({ timeout: 3000 });
}

async function zoomAt(page: Page, across: number, down: number): Promise<void> {
  const { x, y, width, height } = await boxOf(reader(page));
  await page.mouse.dblclick(x + width * across, y + height * down);
  await expect(page.getByText(/^200%/u)).toBeVisible();
  await framesPassed(page);
}

/** A tap soon after a double tap would count as its third. */
async function pastDoubleTap(page: Page): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise((past) => {
        setTimeout(past, ms);
      }),
    PAST_DOUBLE_TAP_MS,
  );
}

async function scrollBy(page: Page, left: number, top: number): Promise<void> {
  await reader(page).evaluate(
    (element, by) => {
      element.scrollBy({ ...by, behavior: "instant" });
    },
    { left, top },
  );
  await framesPassed(page);
}

/** How far down the page is scrolled, and whether it could be scrolled further, so a check never passes on a page that cannot move. */
function scrolled(page: Page): Promise<{ top: number; hasRoom: boolean }> {
  return reader(page).evaluate((element) => ({
    top: element.scrollTop,
    hasRoom:
      element.scrollHeight - element.clientHeight > element.scrollTop + 1,
  }));
}

async function resizeTo(page: Page, window: Window): Promise<void> {
  await page.setViewportSize(window);
  await expect
    .poll(async () => {
      const { width, height } = await boxOf(reader(page));
      return width <= window.width && height <= window.height;
    })
    .toBe(true);
}

async function showControls(page: Page): Promise<void> {
  const show = page.getByRole("button", { name: "Show the controls" });
  if (await show.isVisible()) {
    await page.keyboard.press("m");
  }
  await settle(page.getByRole("button", { name: READER_MORE }));
}

async function rotateOnce(page: Page): Promise<void> {
  await showControls(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const row = page.getByRole("button", { name: "Rotate", exact: true });
  await row.press("Enter");
  await page.keyboard.press("Escape");
  await expect(row).toBeHidden();
  await pageGrownBack(page);
  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
}

const READINGS = [
  { name: "one page", opened: UPRIGHT, zoomed: [0.55, 0.6], number: 1 },
  {
    name: "a rotated page",
    opened: UPRIGHT,
    isRotated: true,
    zoomed: [0.6, 0.52],
    number: 1,
  },
  {
    name: "two pages side by side",
    opened: TURNED,
    look: { layout: "two" },
    zoomed: [0.55, 0.6],
    number: 3,
  },
  {
    name: "two pages side by side from right to left",
    opened: TURNED,
    look: { layout: "two" },
    reading: "rightToLeft",
    zoomed: [0.55, 0.6],
    number: 2,
  },
] as const satisfies readonly {
  readonly name: string;
  readonly opened: Window;
  readonly look?: object;
  readonly reading?: ReadingDirection;
  readonly isRotated?: boolean;
  readonly zoomed: readonly [number, number];
  readonly number: number;
}[];

test.describe("a zoomed page in a window that changes size", () => {
  for (const reading of READINGS) {
    test(
      `keeps the middle of the view on ${reading.name} through every size and back`,
      { tag: "@native" },
      async ({ page }) => {
        const direction =
          "reading" in reading ? reading.reading : "leftToRight";
        await page.setViewportSize(reading.opened);
        await openReader(
          page,
          "look" in reading ? reading.look : {},
          direction,
        );
        if ("isRotated" in reading) {
          await rotateOnce(page);
        }
        if (reading.number > 1) {
          await page.keyboard.press(
            direction === "leftToRight" ? "ArrowRight" : "ArrowLeft",
          );
          await expect(artwork(page, reading.number)).toBeInViewport();
        }
        await zoomAt(page, reading.zoomed[0], reading.zoomed[1]);
        const wanted = await middleOn(page, reading.number);

        for (const window of [
          UPRIGHT_WITH_KEYBOARD,
          UPRIGHT_SPLIT_SCREEN,
          TURNED,
          TURNED_SPLIT_SCREEN,
          UPRIGHT,
        ]) {
          await resizeTo(page, window);
          await framesPassed(page);
          await resizeTo(page, reading.opened);
          await expectMiddle(page, reading.number, wanted);
        }
      },
    );
  }

  test(
    "holds the middle while the window is smaller, not only once it is back",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(UPRIGHT);
      await openReader(page);
      await zoomAt(page, 0.55, 0.6);
      const wanted = await middleOn(page, 1);

      await resizeTo(page, UPRIGHT_WITH_KEYBOARD);
      await expectMiddle(page, 1, wanted);
      await resizeTo(page, UPRIGHT);
      await expectMiddle(page, 1, wanted);

      await resizeTo(page, TURNED);
      await expectMiddle(page, 1, {
        across: RESTING_SHARE,
        down: wanted.down,
      });
      await resizeTo(page, UPRIGHT);
      await expectMiddle(page, 1, wanted);
    },
  );

  test(
    "keeps the corner a reader panned to, through a window that cannot show it in the middle",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(UPRIGHT);
      await openReader(page);
      await zoomAt(page, 0.5, 0.5);
      await scrollBy(page, 5000, 5000);
      const wanted = await middleOn(page, 1);

      for (const window of [TURNED, UPRIGHT_WITH_KEYBOARD]) {
        await resizeTo(page, window);
        await resizeTo(page, UPRIGHT);
        await expectMiddle(page, 1, wanted);
      }
    },
  );

  test(
    "takes the place a reader pans to while the window is smaller",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(UPRIGHT);
      await openReader(page);
      await zoomAt(page, 0.55, 0.6);
      await resizeTo(page, UPRIGHT_WITH_KEYBOARD);
      await framesPassed(page);
      await scrollBy(page, -40, -120);
      const wanted = await middleOn(page, 1);

      await resizeTo(page, UPRIGHT);

      await expectMiddle(page, 1, wanted);
    },
  );

  test(
    "keeps the middle of the view while Reading settings are open and once they close",
    { tag: "@native" },
    async ({ page }) => {
      for (const window of [UPRIGHT, TURNED]) {
        await page.setViewportSize(window);
        await openReader(page);
        await zoomAt(page, 0.5, 0.6);
        const wanted = await middleOn(page, 1);

        await showControls(page);
        await pressControl(
          page.getByRole("button", { name: "Reading settings", exact: true }),
        );
        const row = page.getByRole("button", { name: "Rotate", exact: true });
        await expect(row).toBeVisible();
        await settle(row);
        await expectMiddle(page, 1, wanted);
        await page.keyboard.press("Escape");
        await expect(row).toBeHidden();

        await expectMiddle(page, 1, wanted);
      }
    },
  );

  test(
    "keeps the middle of the view when the keyboard opens for Jump to page and closes again",
    { tag: "@native" },
    async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's own keyboard");
      await page.setViewportSize(UPRIGHT);
      await openReader(page);
      await zoomAt(page, 0.55, 0.6);
      const wanted = await middleOn(page, 1);
      await showControls(page);
      const dialog = await openJump(page);
      await expect(dialog).toBeVisible();

      await showKeyboard(page);
      await expectMiddle(page, 1, wanted);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await hideKeyboard(page);

      await expectMiddle(page, 1, wanted);
    },
  );

  test(
    "keeps the middle of the view after Crop white borders is turned on while zoomed",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(UPRIGHT);
      await openReader(page);
      await zoomAt(page, 0.55, 0.6);
      await showControls(page);
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      const crop = page.getByRole("switch", { name: "Crop white borders" });
      await crop.press("Space");
      await expect(crop).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(crop).toBeHidden();
      await pageGrownBack(page);
      await expect(artwork(page, 1)).toBeVisible();
      await framesPassed(page);
      const wanted = await middleOn(page, 1);

      for (const window of [UPRIGHT_WITH_KEYBOARD, UPRIGHT_SPLIT_SCREEN]) {
        await resizeTo(page, window);
        await expectMiddle(page, 1, wanted);
        await resizeTo(page, UPRIGHT);
        await expectMiddle(page, 1, wanted);
      }
    },
  );
});

test.describe("a page taller than its window at Fit width", () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, openBook: () => tallStripBook() },
  });

  test(
    "keeps a page turned to from a zoomed one at its top when the window shrinks",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(UPRIGHT);
      await openReader(page, { fit: "width" });
      await zoomAt(page, 0.55, 0.6);
      await scrollBy(page, 0, 300);
      await page.keyboard.press("ArrowRight");
      await expect(artwork(page, 2)).toBeInViewport();
      await framesPassed(page);

      await resizeTo(page, UPRIGHT_WITH_KEYBOARD);

      await framesPassed(page);
      expect(await scrolled(page)).toEqual({ top: 0, hasRoom: true });
    },
  );

  test(
    "leaves a page that is not zoomed where the reader scrolled it",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize(UPRIGHT);
      await openReader(page, { fit: "width" });
      await scrollBy(page, 0, 150);

      for (const window of [UPRIGHT_WITH_KEYBOARD, UPRIGHT]) {
        await resizeTo(page, window);
        await framesPassed(page);
        expect(await scrolled(page)).toEqual({ top: 150, hasRoom: true });
      }
    },
  );
});

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where a page drawn at a size begins along one way when a point of it stays put as nearly as the edges of the page allow. */
function startKeeping(
  at: number,
  share: number,
  length: number,
  room: { readonly start: number; readonly length: number },
): number {
  return length <= room.length
    ? room.start + (room.length - length) / 2
    : Math.min(
        room.start,
        Math.max(room.start + room.length - length, at - share * length),
      );
}

async function twiceWithTheMouse(page: Page, { x, y }: Point): Promise<void> {
  await page.mouse.dblclick(x, y);
}

/** Taps twice with a finger's events, which every engine pairs however slowly it takes real taps. */
async function twiceWithAFinger(page: Page, { x, y }: Point): Promise<void> {
  await page.evaluate(
    ({ x, y }) => {
      for (const pointerId of [21, 22]) {
        for (const type of ["pointerdown", "pointerup", "click"]) {
          document.elementFromPoint(x, y)?.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              pointerType: "touch",
              isPrimary: true,
              pointerId,
              detail: type === "click" ? 1 : 0,
            }),
          );
        }
      }
    },
    { x, y },
  );
}

test.describe("zooming out of a page that scrolls at its fit", () => {
  for (const [press, twice] of [
    ["a double click", twiceWithTheMouse],
    ["a double tap", twiceWithAFinger],
  ] as const) {
    for (const fit of ["width", "original"] as const) {
      for (const [where, scrolledTo] of [
        ["the middle", 0.5],
        ["the top", 0],
        ["the bottom", 1],
      ] as const) {
        test(
          `keeps the point of ${press} near its place at ${fit} fit, by ${where} of the page`,
          { tag: "@native" },
          async ({ page }) => {
            await page.setViewportSize(TURNED);
            await openReader(page, { fit });
            const room = await boxOf(reader(page));
            await reader(page).evaluate((element, share) => {
              element.scrollTo({
                left: (element.scrollWidth - element.clientWidth) / 2,
                top: (element.scrollHeight - element.clientHeight) * share,
                behavior: "instant",
              });
            }, scrolledTo);
            await framesPassed(page);
            const fitted = await boxOf(artwork(page, 1));
            expect(fitted.height).toBeGreaterThan(2 * room.height);
            const at = {
              x: room.x + room.width * 0.55,
              y: room.y + room.height * 0.6,
            };
            await twice(page, at);
            await expect(page.getByText(/^200%/u)).toBeVisible();
            await settle(artwork(page, 1).locator(".."));
            await scrollBy(page, 40, 90);
            await expect
              .poll(async () => (await boxOf(artwork(page, 1))).width)
              .toBeCloseTo(2 * fitted.width, 0);
            const zoomed = await boxOf(artwork(page, 1));
            const share = {
              x: (at.x - zoomed.x) / zoomed.width,
              y: (at.y - zoomed.y) / zoomed.height,
            };

            await pastDoubleTap(page);
            await twice(page, at);
            await expect(page.getByText(/^200%/u)).toBeHidden();

            const wanted = {
              x: startKeeping(at.x, share.x, fitted.width, {
                start: room.x,
                length: room.width,
              }),
              y: startKeeping(at.y, share.y, fitted.height, {
                start: room.y,
                length: room.height,
              }),
            };
            await expect
              .poll(async () => {
                const { x, y, width } = await boxOf(artwork(page, 1));
                return Math.max(
                  Math.abs(x - wanted.x),
                  Math.abs(y - wanted.y),
                  Math.abs(width - fitted.width),
                );
              })
              .toBeLessThan(2);
          },
        );
      }
    }
  }
});

test.describe("a zoom from the keys and the wheel", () => {
  const PLACE = { x: 0.7, y: 0.65 };

  async function shareUnder(page: Page, at: Shares): Promise<Shares> {
    const picture = await boxOf(artwork(page, 1));
    return {
      across: (at.across - picture.x) / picture.width,
      down: (at.down - picture.y) / picture.height,
    };
  }

  test("holds the middle of the screen with the keys", async ({
    page,
    platform,
  }) => {
    const command =
      platform === "ios" || platform === "macos" ? "Meta" : "Control";
    await openReader(page);
    await zoomAt(page, 0.5, 0.5);
    await scrollBy(page, 60, 80);
    const wanted = await middleOn(page, 1);

    await page.keyboard.press(`${command}+=`);
    await expect(page.getByText(/^250%/u)).toBeVisible();
    await expectMiddle(page, 1, wanted);
    await page.keyboard.press(`${command}+-`);

    await expect(page.getByText(/^200%/u)).toBeVisible();
    await expectMiddle(page, 1, wanted);
  });

  for (const controls of ["hidden", "shown"] as const) {
    test(`stays where it is scrolled as soon as the zoom is laid out, with the controls ${controls}`, async ({
      page,
      platform,
    }) => {
      const usesCommand = platform === "ios" || platform === "macos";
      const to = { left: 30, top: 50 };
      await openReader(page);
      await zoomAt(page, 0.5, 0.5);
      if (controls === "shown") {
        await showControls(page);
      }

      await reader(page).evaluate(
        async (element, { to, usesCommand }) => {
          await new Promise(requestAnimationFrame);
          const across = element.scrollWidth;
          element.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "=",
              code: "Equal",
              bubbles: true,
              cancelable: true,
              ctrlKey: !usesCommand,
              metaKey: usesCommand,
            }),
          );
          for (let turn = 0; element.scrollWidth === across; turn += 1) {
            if (turn === 100) {
              throw new Error("the zoom was not laid out within a frame");
            }
            await Promise.resolve();
          }
          element.scrollTo({ ...to, behavior: "instant" });
        },
        { to, usesCommand },
      );

      await expect(page.getByText(/^250%/u)).toBeVisible();
      await framesPassed(page);
      expect(
        await reader(page).evaluate(({ scrollLeft, scrollTop }) => ({
          left: scrollLeft,
          top: scrollTop,
        })),
      ).toEqual(to);
    });
  }

  test("holds the point under the pointer with the wheel, however fast it turns", async ({
    page,
  }) => {
    await openReader(page);
    await zoomAt(page, 0.5, 0.5);
    const view = await boxOf(reader(page));
    const at = {
      across: view.x + view.width * PLACE.x,
      down: view.y + view.height * PLACE.y,
    };
    const wanted = await shareUnder(page, at);

    await reader(page).evaluate((element, { across, down }) => {
      for (let turn = 0; turn < 2; turn += 1) {
        element.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            ctrlKey: true,
            deltaY: -1,
            clientX: across,
            clientY: down,
          }),
        );
      }
    }, at);

    await expect(page.getByText(/^313%/u)).toBeVisible();
    await framesPassed(page);
    const found = await shareUnder(page, at);
    expect(Math.abs(found.across - wanted.across)).toBeLessThan(NEAR_SHARE);
    expect(Math.abs(found.down - wanted.down)).toBeLessThan(NEAR_SHARE);
  });
});
