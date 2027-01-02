import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  holdControls,
  markStripSeen,
  PAGE_COUNT,
  pressControl,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { upNext } from "./reader-up-next-turn.ts";
import { devToolsFinger, type Point } from "./touch-finger.ts";

const BEFORE_LAST = PAGE_COUNT - 1;
const UPRIGHT = { width: 412, height: 915 } as const;
const BESIDE_THE_PAGE = [
  { name: "a sideways phone", viewport: { width: 915, height: 412 } },
  { name: "a tablet", viewport: { width: 1280, height: 620 } },
] as const;
const MOVES = { steps: 12 } as const;
const TURN_PX = -200;
const TOO_SHORT_TO_TURN_PX = -35;
const SCROLL_PX = -120;
const SCROLLED_PX = 40;

test.use({
  backend: readerBackend(DEFAULT_BACKEND, {
    reading: { state: "started", page: BEFORE_LAST },
    startPage: BEFORE_LAST - 1,
  }),
});

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
  "real touches go through Chromium's DevTools protocol on a touch screen",
);

async function openBook(
  page: Page,
  viewport: { readonly width: number; readonly height: number },
): Promise<void> {
  await page.setViewportSize(viewport);
  await servePages(page);
  await markStripSeen(page, { "omnileaf.readerGuide.leftToRight": "seen" });
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await onPage(page, BEFORE_LAST);
}

async function onPage(page: Page, number: number): Promise<void> {
  await expect(
    page
      .getByRole("main")
      .getByRole("img", { name: `Page ${String(number)}`, exact: true }),
  ).toBeInViewport({ ratio: 0.9 });
}

async function drag(page: Page, from: Point, by: Point): Promise<void> {
  const finger = await devToolsFinger(page, from, {
    ...MOVES,
    afterEachMove: () => framesPassed(page),
  });
  await finger.to(by.x, by.y);
  await finger.release();
}

function settingsButton(page: Page): Locator {
  return page.getByRole("button", { name: "Reading settings", exact: true });
}

/** The lowest place in the middle of a list that leaves a drag to the list, as a slider would keep it. */
function gripOf(list: Locator): Promise<Point> {
  return list.evaluate((element) => {
    const keepsDrags = (part: Element): boolean =>
      getComputedStyle(part).touchAction === "none" ||
      (part !== element &&
        part.parentElement !== null &&
        keepsDrags(part.parentElement));
    const { x, width, top, bottom } = element.getBoundingClientRect();
    const middle = x + width / 2;
    for (let y = Math.floor(bottom) - 8; y > top; y -= 4) {
      const part = document.elementFromPoint(middle, y);
      if (part !== null && element.contains(part) && !keepsDrags(part)) {
        return { x: middle, y };
      }
    }
    throw new Error("the list shows nothing to drag it by");
  });
}

/** Drags a list up with one finger from its start, and expects it to follow. */
async function expectScrolls(page: Page, list: Locator): Promise<void> {
  await list.evaluate((element) => {
    element.scrollTop = 0;
  });
  await drag(page, await gripOf(list), { x: 0, y: SCROLL_PX });
  await expect
    .poll(() => list.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(SCROLLED_PX);
}

for (const { name, viewport } of BESIDE_THE_PAGE) {
  test(
    `the settings beside the page scroll before and after a swipe turns it on ${name}`,
    { tag: "@native" },
    async ({ page }) => {
      await openBook(page, viewport);
      await pressControl(settingsButton(page), "tap");
      await panelAtRest(page);
      const list = page.locator("[data-reader-settings]");
      await expectScrolls(page, list);

      await drag(
        page,
        { x: viewport.width * 0.45, y: viewport.height / 2 },
        { x: TURN_PX, y: 0 },
      );
      await onPage(page, PAGE_COUNT);

      await expectScrolls(page, list);
      await expectScrolls(page, list);
    },
  );
}

test(
  "the settings scroll when opened after a drag too short to turn the page",
  { tag: "@native" },
  async ({ page }) => {
    await openBook(page, UPRIGHT);
    await holdControls(page.getByRole("slider", { name: "Page" }));

    await drag(
      page,
      { x: UPRIGHT.width / 2, y: UPRIGHT.height / 2 },
      { x: TOO_SHORT_TO_TURN_PX, y: 0 },
    );
    await pressControl(settingsButton(page), "tap");
    await panelAtRest(page);

    await expectScrolls(page, page.locator("[data-reader-settings]"));
    await onPage(page, BEFORE_LAST);
  },
);

test(
  "Up next scrolls after swipes turned to it",
  { tag: "@native" },
  async ({ page }) => {
    await openBook(page, BESIDE_THE_PAGE[0].viewport);
    const { width, height } = viewportOf(page);
    const middle = { x: width * 0.7, y: height / 2 };

    await drag(page, middle, { x: TURN_PX, y: 0 });
    await onPage(page, PAGE_COUNT);
    await drag(page, middle, { x: TURN_PX, y: 0 });
    await expect(upNext(page)).toBeVisible();
    await settle(page.getByRole("main"));

    await expectScrolls(page, page.locator("[data-up-next] .overflow-y-auto"));
  },
);
