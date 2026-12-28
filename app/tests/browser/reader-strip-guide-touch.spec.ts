import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import { devToolsFinger, type Point } from "./touch-finger.ts";

const PORTRAIT_CARD_WIDTH = 358;
const CARD_MARGIN = 16;
const SYSTEM_BAR = 24;
const BELOW_THE_CARD = 8;
const BESIDE_THE_CARD = 20;
const SWIPE_PX = 120;
const SWIPE_STEPS = 8;
const SMALL_LANDSCAPE = { width: 640, height: 320 };
const PHONES_ON_THEIR_SIDE = [
  SMALL_LANDSCAPE,
  { width: 780, height: 360 },
  { width: 891, height: 411 },
];

test.use({
  reducedMotion: "reduce",
  backend: tallStripBackend(DEFAULT_BACKEND),
});

function strip(page: Page): Locator {
  return page.locator("[data-strip]");
}

function guide(page: Page): Locator {
  return page.getByRole("note", { name: /^(Tap|Click) to scroll$/ });
}

function doneButton(page: Page): Locator {
  return guide(page).getByRole("button", { name: "Got it" });
}

function scrollTopOf(page: Page): Promise<number> {
  return strip(page).evaluate((element) => element.scrollTop);
}

async function showStrip(page: Page): Promise<void> {
  await expect(strip(page)).toBeVisible();
  await expect(
    strip(page).getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
}

async function openWithGuide(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    localStorage.setItem(key, "seen");
  }, `omnileaf.stripFound.${BOOK_SERIES_ID}`);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await showStrip(page);
  await expect(guide(page)).toBeVisible();
}

async function keepSystemBars(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: SYSTEM_BAR, bottom: SYSTEM_BAR, left: 0, right: 0 },
  });
}

function inScrollDownBand(page: Page): Point {
  const { width, height } = viewportOf(page);
  return { x: width / 2, y: height - BELOW_THE_CARD };
}

function inControlsBand(page: Page): Point {
  return { x: BESIDE_THE_CARD, y: viewportOf(page).height / 2 };
}

async function press(page: Page, { x, y }: Point): Promise<void> {
  if (test.info().project.use.hasTouch === true) {
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.click(x, y);
  }
}

async function expectOnlyTheGuideClosed(page: Page): Promise<void> {
  await expect(guide(page)).toHaveCount(0);
  await framesPassed(page);
  expect(await scrollTopOf(page)).toBe(0);
  await expect(
    page.locator('[data-tap-zones] > button[aria-label="Show the controls"]'),
  ).toHaveCount(1);
}

for (const [held, turned] of [
  ["upright", false],
  ["on its side", true],
] as const) {
  test.describe(`a screen ${held}`, () => {
    test.beforeEach(async ({ page, isMobile }) => {
      test.skip(turned && !isMobile, "a desktop window has no side to turn to");
      if (turned) {
        await page.setViewportSize(SMALL_LANDSCAPE);
      }
      await openWithGuide(page);
    });

    test(
      `a press outside the strip's guide only closes it, for good, and the next one scrolls, ${held}`,
      { tag: "@native" },
      async ({ page }) => {
        await press(page, inScrollDownBand(page));
        await expectOnlyTheGuideClosed(page);

        await press(page, inScrollDownBand(page));
        await expect.poll(() => scrollTopOf(page)).toBeGreaterThan(0);

        await page.reload();
        await showStrip(page);
        await expect(guide(page)).toHaveCount(0);
      },
    );

    test(
      `a press on the middle closes the strip's guide without the controls, ${held}`,
      { tag: "@native" },
      async ({ page }) => {
        await press(page, inControlsBand(page));

        await expectOnlyTheGuideClosed(page);
      },
    );

    test(
      `a swipe outside the strip's guide only closes it, ${held}`,
      { tag: "@native" },
      async ({ page, browserName, hasTouch }) => {
        test.skip(
          browserName !== "chromium" || !hasTouch,
          "only Chromium takes a real finger's swipe",
        );
        const start = inControlsBand(page);
        const finger = await devToolsFinger(page, start, {
          steps: SWIPE_STEPS,
        });
        await finger.to(0, -SWIPE_PX);
        expect(await scrollTopOf(page)).toBe(0);
        await finger.release();

        await expectOnlyTheGuideClosed(page);
      },
    );
  });
}

test.describe("the guide's card on an Android phone on its side", () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone look");
  });

  for (const size of PHONES_ON_THEIR_SIDE) {
    test(
      `keeps its upright size and margin above the system bar at ${String(size.width)} by ${String(size.height)}`,
      { tag: "@native" },
      async ({ page }) => {
        await keepSystemBars(page);
        await page.setViewportSize(size);
        await openWithGuide(page);

        const card = await boxOf(guide(page));

        expect(card.width).toBeCloseTo(PORTRAIT_CARD_WIDTH, 0);
        expect(card.x + card.width / 2).toBeCloseTo(size.width / 2, 0);
        expect(size.height - (card.y + card.height)).toBeCloseTo(
          SYSTEM_BAR + CARD_MARGIN,
          0,
        );
        expect(card.y).toBeGreaterThanOrEqual(SYSTEM_BAR);
        await doneButton(page).tap();
        await expect(guide(page)).toHaveCount(0);
      },
    );
  }

  test(
    "keeps Got it in reach on a small screen at the largest text",
    { tag: "@native" },
    async ({ page }) => {
      await keepSystemBars(page);
      await page.setViewportSize(SMALL_LANDSCAPE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openWithGuide(page);

      const card = await boxOf(guide(page));
      const done = await boxOf(doneButton(page));

      expect(card.y).toBeGreaterThanOrEqual(SYSTEM_BAR);
      expect(done.y).toBeGreaterThanOrEqual(card.y);
      expect(done.y + done.height).toBeLessThanOrEqual(card.y + card.height);
      await doneButton(page).tap();
      await expect(guide(page)).toHaveCount(0);
    },
  );
});
