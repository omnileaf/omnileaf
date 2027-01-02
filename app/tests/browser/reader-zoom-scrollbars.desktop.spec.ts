import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

type Fit = "screen" | "width" | "original";

const WINDOW = { width: 1280, height: 500 };
const SHORTER_WINDOW = { width: 1280, height: 440 };
const POINT = { x: 700, y: 300 };
const NEAR_PX = 3;
const DRAGGED_PX = 60;
const PAST_DOUBLE_CLICK_MS = 600;

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Only Chromium can be told to show scrollbars that take up room.",
);

test.use({
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
  viewport: WINDOW,
  backend: { ...DEFAULT_BACKEND, openBook: () => readerBook(NOT_STARTED) },
});

function reader(page: Page): Locator {
  return page.locator("[data-shown-page]");
}

function artwork(page: Page): Locator {
  return page.locator('[data-shown-page] img[alt="Page 1"][data-decoded]');
}

async function openReader(page: Page, fit: Fit): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({
      layout: "one",
      ...INSTANT_TURNS,
      fit,
    }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(artwork(page)).toBeVisible();
  await framesPassed(page);
}

async function openSettings(page: Page): Promise<void> {
  if (
    await page.getByRole("button", { name: "Show the controls" }).isVisible()
  ) {
    await page.keyboard.press("m");
  }
  await settle(page.getByRole("button", { name: READER_MORE }));
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
}

async function rotate(page: Page, times: number): Promise<void> {
  await openSettings(page);
  const row = page.getByRole("button", { name: "Rotate", exact: true });
  for (let turn = 1; turn <= times; turn += 1) {
    await row.press("Enter");
    await expect(artwork(page)).toHaveCSS("rotate", `${String(turn * 90)}deg`);
  }
  await page.keyboard.press("Escape");
  await expect(row).toBeHidden();
}

async function chooseFit(page: Page, name: string): Promise<void> {
  await openSettings(page);
  const fit = page.getByRole("combobox", { name: "Fit page to" });
  await fit.click();
  await page.getByRole("option", { name }).click();
  await expect(fit).toHaveText(new RegExp(name, "u"));
  await page.keyboard.press("Escape");
  await expect(fit).toBeHidden();
  await framesPassed(page);
}

async function scrollTo(page: Page, share: number): Promise<void> {
  await reader(page).evaluate((element, share) => {
    element.scrollTo({
      left: (element.scrollWidth - element.clientWidth) * share,
      top: (element.scrollHeight - element.clientHeight) * share,
      behavior: "instant",
    });
  }, share);
  await framesPassed(page);
}

function scrolledTo(page: Page): Promise<number> {
  return reader(page).evaluate((element) => element.scrollTop);
}

/** The scrollbars' own thickness, which is nothing where they float over the page. */
function barsOf(page: Page): Promise<{ beside: number; below: number }> {
  return reader(page).evaluate((element) => {
    if (!(element instanceof HTMLElement)) {
      throw new TypeError("The reader is not an HTML element.");
    }
    return {
      beside: element.offsetWidth - element.clientWidth,
      below: element.offsetHeight - element.clientHeight,
    };
  });
}

/** Drags the reader's own scrollbar, which scrolls it with no wheel or key to end a held zoom. */
async function dragScrollbar(page: Page, by: number): Promise<void> {
  const before = await scrolledTo(page);
  const { x, y, width, height } = await boxOf(reader(page));
  const { beside, share } = await reader(page).evaluate((element) => ({
    beside: (element as HTMLElement).offsetWidth - element.clientWidth,
    share:
      (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
  }));
  const bar = { x: x + width - beside / 2, y: y + height * share };
  await page.mouse.move(bar.x, bar.y);
  await page.mouse.down();
  await page.mouse.move(bar.x, bar.y + by, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs((await scrolledTo(page)) - before))
    .toBeGreaterThan(Math.abs(by));
  await framesPassed(page);
}

/** How far down the page the point that gets clicked falls, as a share of the page. */
async function shareUnderPoint(page: Page): Promise<number> {
  const { y, height } = await boxOf(artwork(page));
  return (POINT.y - y) / height;
}

/** Resizes the window and waits for the page to be laid out in it, which reads the reader's room anew with the scrollbars it has then. */
async function resizeTo(page: Page, window: typeof WINDOW): Promise<void> {
  await page.setViewportSize(window);
  await expect
    .poll(async () => {
      const room = await reader(page)
        .locator('[data-turns="0"]')
        .evaluate((cell) =>
          Number.parseFloat(getComputedStyle(cell).minHeight),
        );
      return window.height - room;
    })
    .toBeGreaterThanOrEqual(0);
  await expect
    .poll(async () => (await boxOf(reader(page))).height)
    .toBe(window.height);
  await framesPassed(page);
  await framesPassed(page);
}

/** How far down the window a point of the page is from where it was clicked. */
async function pixelsOff(page: Page, down: number): Promise<number> {
  const { y, height } = await boxOf(artwork(page));
  return Math.abs(y + down * height - POINT.y);
}

async function doubleClick(page: Page): Promise<void> {
  await page.evaluate(
    (ms) => new Promise((past) => setTimeout(past, ms)),
    PAST_DOUBLE_CLICK_MS,
  );
  await page.mouse.dblclick(POINT.x, POINT.y);
}

async function zoomIn(page: Page): Promise<void> {
  await doubleClick(page);
  await expect(page.getByText(/^200%/u)).toBeVisible();
  await framesPassed(page);
}

async function zoomOut(page: Page): Promise<void> {
  await doubleClick(page);
  await expect(page.getByText(/^200%/u)).toBeHidden();
  await framesPassed(page);
}

for (const { fit, turns, name } of [
  { fit: "width", turns: 0, name: "at Width fit" },
  { fit: "original", turns: 0, name: "at Original fit" },
  { fit: "width", turns: 1, name: "turned right at Width fit" },
  { fit: "width", turns: 3, name: "turned left at Width fit" },
  { fit: "original", turns: 1, name: "turned right at Original fit" },
] as const) {
  test(`keeps the point double-clicked into a page ${name}`, async ({
    page,
  }) => {
    await openReader(page, fit);
    await rotate(page, turns);
    await resizeTo(page, SHORTER_WINDOW);
    await scrollTo(page, 0.4);
    expect((await barsOf(page)).beside).toBeGreaterThan(0);
    const down = await shareUnderPoint(page);

    await zoomIn(page);

    await expect.poll(() => pixelsOff(page, down)).toBeLessThan(NEAR_PX);
  });

  test(`keeps the point double-clicked out of a page ${name}`, async ({
    page,
  }) => {
    await openReader(page, fit);
    await rotate(page, turns);
    await zoomIn(page);
    await resizeTo(page, SHORTER_WINDOW);
    await scrollTo(page, 0.45);
    expect((await barsOf(page)).below).toBeGreaterThan(0);
    const down = await shareUnderPoint(page);

    await zoomOut(page);

    await expect.poll(() => pixelsOff(page, down)).toBeLessThan(NEAR_PX);
  });

  test(`leaves a page ${name} where its scrollbar was dragged after a zoom out when the window resizes`, async ({
    page,
  }) => {
    await openReader(page, fit);
    await rotate(page, turns);
    await zoomIn(page);
    await resizeTo(page, SHORTER_WINDOW);
    await scrollTo(page, 0.45);
    await zoomOut(page);
    await scrollTo(page, 0.6);
    await dragScrollbar(page, -DRAGGED_PX);
    const top = await scrolledTo(page);

    await resizeTo(page, WINDOW);

    expect(Math.abs((await scrolledTo(page)) - top)).toBeLessThan(NEAR_PX);
  });
}

test("keeps the point double-clicked into a page at Screen fit, whose scrollbars come with the zoom", async ({
  page,
}) => {
  await openReader(page, "screen");
  expect(await barsOf(page)).toEqual({ beside: 0, below: 0 });
  const down = await shareUnderPoint(page);

  await zoomIn(page);

  expect((await barsOf(page)).beside).toBeGreaterThan(0);
  await expect.poll(() => pixelsOff(page, down)).toBeLessThan(NEAR_PX);
});

test("keeps the middle a zoomed page's scrollbar was dragged to when the window resizes", async ({
  page,
}) => {
  await openReader(page, "width");
  await resizeTo(page, SHORTER_WINDOW);
  await scrollTo(page, 0.6);
  await zoomIn(page);
  await dragScrollbar(page, -DRAGGED_PX);
  const middleDown = async () => {
    const view = await reader(page).evaluate(
      ({ clientHeight }) => clientHeight,
    );
    const { y, height } = await boxOf(artwork(page));
    return (view / 2 - y) / height;
  };
  const wanted = await middleDown();

  await resizeTo(page, WINDOW);

  await expect
    .poll(async () => Math.abs((await middleDown()) - wanted))
    .toBeLessThan(0.002);
});

test("changes the fit after a zoom out as it does with no zoom before it", async ({
  page,
}) => {
  await openReader(page, "width");
  await resizeTo(page, SHORTER_WINDOW);
  async function throughOriginalAndBack(): Promise<number[]> {
    await scrollTo(page, 0.5);
    await chooseFit(page, "Original");
    const original = await scrolledTo(page);
    await chooseFit(page, "Width");
    return [original, await scrolledTo(page)];
  }
  const plain = await throughOriginalAndBack();
  expect(plain[0]).toBeGreaterThan(0);

  await resizeTo(page, WINDOW);
  await scrollTo(page, 0.2);
  await zoomIn(page);
  await resizeTo(page, SHORTER_WINDOW);
  await zoomOut(page);

  expect(await throughOriginalAndBack()).toEqual(plain);
});

test("ends a zoom's hold even when the reader's new size is never reported", async ({
  page,
}) => {
  await openReader(page, "width");
  await scrollTo(page, 0.4);
  await zoomIn(page);
  const down = await shareUnderPoint(page);
  await reader(page).evaluate((element) => {
    if (!(element instanceof HTMLElement)) {
      throw new TypeError("The reader is not an HTML element.");
    }
    const unreported = element.offsetHeight + 1;
    Object.defineProperty(element, "offsetHeight", {
      configurable: true,
      get: () => unreported,
    });
  });

  await zoomOut(page);
  await framesPassed(page);
  await expect.poll(() => pixelsOff(page, down)).toBeLessThan(NEAR_PX);

  await reader(page).evaluate((element) => {
    Reflect.deleteProperty(element, "offsetHeight");
  });
  await dragScrollbar(page, DRAGGED_PX);
  const top = await scrolledTo(page);
  await resizeTo(page, SHORTER_WINDOW);
  expect(Math.abs((await scrolledTo(page)) - top)).toBeLessThan(NEAR_PX);
});
