import type { CDPSession, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  BOOK_ID,
  PAGE_COUNT,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import type { Point } from "./touch-finger.ts";

const OPENED_ON = 14;
const OPENING = {
  reading: { state: "started", page: OPENED_ON },
  startPage: OPENED_ON - 1,
} as const;
const SWIPE_PX = -90;
const SWIPE_STEPS = 8;
const STEP_MS = 14;
const TAPPED_MS = 12;
const TAPS_APART_MS = 50;
const SOON_AFTER_MS = [40, 95, 145] as const;
const PAST_DOUBLE_TAP_MS = 600;
const PAST_THE_FLING_MS = 1000;

interface Hand {
  readonly swipe: (from: Point) => Promise<void>;
  readonly tap: (at: Point) => Promise<void>;
  readonly rest: (ms: number) => void;
}

test.use({ backend: readerBackend(DEFAULT_BACKEND, OPENING) });

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
  "real touches go through Chromium's DevTools protocol on a touch screen",
);

async function waitInPage(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    (wait) =>
      new Promise((past) => {
        setTimeout(past, wait);
      }),
    ms,
  );
}

/** Stamps each touch with when the finger moved, which the page and the browser's gestures go by, so a slow machine leaves the gaps between touches as they are. */
function handOf(session: CDPSession): Hand {
  let fingerAtMs = Date.now();
  const rest = (ms: number): void => {
    fingerAtMs += ms;
  };
  const send = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    at?: Point,
  ): Promise<void> => {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at === undefined ? [] : [at],
      timestamp: fingerAtMs / 1000,
    });
  };
  return {
    rest,
    swipe: async (from) => {
      await send("touchStart", from);
      for (let step = 1; step <= SWIPE_STEPS; step += 1) {
        rest(STEP_MS);
        await send("touchMove", {
          x: from.x + (SWIPE_PX * step) / SWIPE_STEPS,
          y: from.y,
        });
      }
      await send("touchEnd");
    },
    tap: async (at) => {
      await send("touchStart", at);
      rest(TAPPED_MS);
      await send("touchEnd");
    },
  };
}

async function openBook(page: Page, look: object): Promise<Hand> {
  await servePages(page);
  await page.addInitScript((stored) => {
    localStorage.setItem("omnileaf.readerSettings.all", stored);
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  }, JSON.stringify(look));
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("main").getByRole("img", {
      name: `Page ${String(OPENED_ON)}`,
      exact: true,
    }),
  ).toBeVisible();
  return handOf(await page.context().newCDPSession(page));
}

async function middleOf(page: Page): Promise<Point> {
  const { x, y, width, height } = await boxOf(
    page.locator("[data-middle-zone]").first(),
  );
  return { x: x + width / 2, y: y + height / 2 };
}

async function nextPageZoneOf(page: Page): Promise<Point> {
  const { x, y, width, height } = await boxOf(
    page.locator("[data-middle-zone]").first(),
  );
  const right = page.viewportSize()?.width ?? 0;
  return { x: (x + width + right) / 2, y: y + height / 2 };
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

for (const turns of [{ pageTurn: "slide" }, INSTANT_TURNS]) {
  for (const afterMs of SOON_AFTER_MS) {
    test(
      `zooms on a double tap ${String(afterMs)} ms after a swipe turned the page with ${turns.pageTurn}`,
      { tag: "@native" },
      async ({ page }) => {
        const hand = await openBook(page, turns);
        const middle = await middleOf(page);

        await hand.swipe({ x: middle.x - SWIPE_PX / 2, y: middle.y });
        hand.rest(afterMs);
        await hand.tap(middle);
        hand.rest(TAPS_APART_MS);
        await hand.tap(middle);

        await expect(page.getByText("200%", { exact: false })).toBeVisible();
        await expectOnPage(page, OPENED_ON + 1);
      },
    );
  }
}

for (const afterMs of SOON_AFTER_MS) {
  test(
    `turns the page once more for a tap at its side ${String(afterMs)} ms after a swipe`,
    { tag: "@native" },
    async ({ page }) => {
      const hand = await openBook(page, { pageTurn: "slide" });
      const middle = await middleOf(page);
      const side = await nextPageZoneOf(page);

      await hand.swipe({ x: middle.x - SWIPE_PX / 2, y: middle.y });
      hand.rest(afterMs);
      await hand.tap(side);

      await expectOnPage(page, OPENED_ON + 2);
      await waitInPage(page, PAST_DOUBLE_TAP_MS);
      await expect(page.getByText("200%", { exact: false })).toBeHidden();
    },
  );
}

test(
  "turns three pages without zooming for three quick swipes",
  { tag: "@native" },
  async ({ page }) => {
    const hand = await openBook(page, { pageTurn: "slide" });
    const middle = await middleOf(page);
    const from = { x: middle.x - SWIPE_PX / 2, y: middle.y };

    for (let swipes = 0; swipes < 3; swipes += 1) {
      await hand.swipe(from);
      hand.rest(TAPS_APART_MS);
    }

    await expectOnPage(page, OPENED_ON + 3);
    await waitInPage(page, PAST_THE_FLING_MS);
    await expect(page.getByText("200%", { exact: false })).toBeHidden();
  },
);
