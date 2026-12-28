import type { Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import { finishHeldMotions } from "./played-motion.ts";
import {
  BOOK_ID,
  PAGE_COUNT,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { stopTheClock } from "./stopped-clock.ts";

const OPENING = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;
const PAGE_REFRAME = "reader-page-reframe";
const HOLD_AHEAD_MS = 500;
const WAIT_PAST_DOUBLE_TAP_MS = 600;
const TAPS_APART_MS = 150;
const TAPPED_MS = 40;
const JUST_PAST_THE_LANDING_MS = 60;
const TIMER_LATE_MS = 200;
const LONG_AGO_MS = 1000;
const FLICK_PX = -90;
const SLOW_MOVES = 60;
const SLOW_MOVE_PX = -1 / 3;
const ROUNDING_PX = 1.5;
const A = 11;
const B = 12;
const C = 13;

type Named = "named" | "unnamed";

interface Finger {
  readonly id: number;
  readonly across?: number;
  readonly at?: number;
}

/** A finger on the middle of the page, sent as events so WebKit can take it too and every order can be had. */
interface Hand {
  readonly now: number;
  press: (finger: Finger) => Promise<void>;
  move: (finger: Finger) => Promise<void>;
  lift: (finger: Finger) => Promise<void>;
  cancel: (finger: Finger) => Promise<void>;
  click: (id: number, named?: Named) => Promise<void>;
}

test.use({ backend: readerBackend(DEFAULT_BACKEND, OPENING) });

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.use.hasTouch !== true, "fingers on a page");
  await servePages(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.readerSettings.all",
      JSON.stringify({ pageTurn: "slide" }),
    );
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(artwork(page)).toBeVisible();
  const hide = page.getByRole("button", { name: "Hide the controls" });
  await hide.focus();
  await page.keyboard.press("Enter");
  await expect(restingCount(page)).toBeVisible();
});

function artwork(page: Page) {
  return page
    .getByRole("main")
    .getByRole("img", { name: "Page 14", exact: true });
}

function restingCount(page: Page) {
  return page.locator("[data-reader-resting-count]");
}

function zoomed(page: Page) {
  return page.getByText("200%", { exact: false });
}

async function handOn(page: Page): Promise<Hand> {
  await page.clock.install();
  await stopTheClock(page, HOLD_AHEAD_MS);
  const now = await page.evaluate(() => performance.now());
  const box = await boxOf(page.locator("[data-middle-zone]"));
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const send = (type: string, { id, across = 0, at = now }: Finger) =>
    page.evaluate(
      ({ type, id, x, y, at }) => {
        const init = {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: x,
          clientY: y,
          detail: type === "click" ? 1 : 0,
        };
        const event =
          type === "click" && id === null
            ? new MouseEvent(type, init)
            : new PointerEvent(type, {
                ...init,
                pointerId: id ?? 0,
                pointerType: "touch",
                isPrimary: true,
              });
        Object.defineProperty(event, "timeStamp", { value: at });
        document.querySelector("[data-middle-zone]")?.dispatchEvent(event);
      },
      {
        type,
        id: Number.isNaN(id) ? null : id,
        x: middle.x + across,
        y: middle.y,
        at,
      },
    );
  return {
    now,
    press: (finger) => send("pointerdown", finger),
    move: (finger) => send("pointermove", finger),
    lift: (finger) => send("pointerup", finger),
    cancel: (finger) => send("pointercancel", finger),
    click: (id, named = "named") =>
      send("click", { id: named === "named" ? id : Number.NaN }),
  };
}

async function tapTwiceBeforeAnyClick(hand: Hand): Promise<void> {
  const secondAt = hand.now + TAPS_APART_MS;
  await hand.press({ id: A });
  await hand.lift({ id: A, at: hand.now + TAPPED_MS });
  await hand.press({ id: B, at: secondAt });
  await hand.lift({ id: B, at: secondAt + TAPPED_MS });
}

async function tapThenPressAgain(hand: Hand): Promise<void> {
  await hand.press({ id: A });
  await hand.lift({ id: A, at: hand.now + TAPPED_MS });
  await hand.click(A);
  await hand.press({ id: B, at: hand.now + TAPS_APART_MS });
  await hand.lift({ id: B, at: hand.now + TAPS_APART_MS + TAPPED_MS });
}

async function expectZoomedOnPage14(page: Page): Promise<void> {
  await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);
  await expect(zoomed(page)).toBeVisible();
  await expect(restingCount(page)).toHaveCount(1);
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page 14 of ${String(PAGE_COUNT)}`,
  );
}

for (const named of ["named", "unnamed"] as const) {
  test(
    `zooms on two taps whose ${named} clicks both come after the second press`,
    { tag: "@native" },
    async ({ page }) => {
      const hand = await handOn(page);

      await tapTwiceBeforeAnyClick(hand);
      await hand.click(A, named);
      await hand.click(B, named);

      await expectZoomedOnPage14(page);
    },
  );
}

test(
  "zooms on a double tap with unnamed clicks after a press that never became one",
  { tag: "@native" },
  async ({ page }) => {
    const hand = await handOn(page);
    await hand.press({ id: C, at: hand.now - LONG_AGO_MS });
    await hand.lift({ id: C, at: hand.now - LONG_AGO_MS / 2 });

    await hand.press({ id: A });
    await hand.lift({ id: A, at: hand.now + TAPPED_MS });
    await hand.click(A, "unnamed");
    await hand.press({ id: B, at: hand.now + TAPS_APART_MS });
    await hand.lift({ id: B, at: hand.now + TAPS_APART_MS + TAPPED_MS });
    await hand.click(B, "unnamed");

    await expectZoomedOnPage14(page);
  },
);

test(
  "keeps the zoom when a finger drags between the two clicks of a double tap",
  { tag: "@native" },
  async ({ page }) => {
    const hand = await handOn(page);
    await tapTwiceBeforeAnyClick(hand);

    await hand.click(A);
    await hand.press({ id: C, at: hand.now + 2 * TAPS_APART_MS });
    await hand.move({ id: C, across: FLICK_PX });
    await hand.click(B);
    await hand.lift({ id: C, across: FLICK_PX });

    await expectZoomedOnPage14(page);
  },
);

test(
  "keeps the zoom and the page when the wait for a click runs out late",
  { tag: "@native" },
  async ({ page }) => {
    const hand = await handOn(page);
    await tapThenPressAgain(hand);
    await page.clock.fastForward(TIMER_LATE_MS);

    await hand.press({ id: C, at: hand.now + 2 * TAPS_APART_MS });
    await hand.move({ id: C, across: FLICK_PX });
    await hand.lift({ id: C, across: FLICK_PX });
    await hand.click(B);

    await expectZoomedOnPage14(page);
  },
);

test(
  "zooms square on the page when a drag had begun to slide it",
  { tag: "@native" },
  async ({ page }) => {
    const hand = await handOn(page);
    await tapThenPressAgain(hand);
    await page.clock.runFor(JUST_PAST_THE_LANDING_MS);

    await hand.press({ id: C, at: hand.now + 2 * TAPS_APART_MS });
    await hand.move({ id: C, across: FLICK_PX });
    await hand.click(B);
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    await expect(zoomed(page)).toBeVisible();
    expect(await sidewaysShift(page)).toBe(0);
  },
);

/** How far the shown page's place is moved aside by a page turn's drag. */
async function sidewaysShift(page: Page): Promise<number> {
  return page.locator('[data-turns="0"]').evaluate((cell) => {
    const [across = "0"] = getComputedStyle(cell).translate.split(" ");
    const shift = Number.parseFloat(across);
    return Number.isNaN(shift) ? 0 : shift;
  });
}

for (const { way, across } of [
  { way: "left", across: SLOW_MOVE_PX },
  { way: "right", across: -SLOW_MOVE_PX },
]) {
  test(
    `follows an early finger that drags slowly ${way}`,
    { tag: "@native" },
    async ({ page }) => {
      const hand = await handOn(page);
      await tapThenPressAgain(hand);
      await hand.press({ id: C, at: hand.now + 2 * TAPS_APART_MS });
      await hand.click(B);
      await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);
      await expect(zoomed(page)).toBeVisible();
      await finishHeldMotions(page, PAGE_REFRAME);
      const before = await boxOf(artwork(page));

      for (let step = 1; step <= SLOW_MOVES; step += 1) {
        await hand.move({ id: C, across: across * step });
      }

      await page.clock.resume();
      await framesPassed(page);
      const after = await boxOf(artwork(page));
      expect(Math.abs(after.x - before.x - across * SLOW_MOVES)).toBeLessThan(
        ROUNDING_PX,
      );
    },
  );
}

for (const end of ["lift", "cancel"] as const) {
  test(
    `leaves the zoomed page still for a pen that hovers after its ${end}`,
    { tag: "@native" },
    async ({ page }) => {
      const hand = await handOn(page);
      await tapThenPressAgain(hand);
      await hand.press({ id: C, at: hand.now + 2 * TAPS_APART_MS });
      await hand.click(B);
      await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);
      await expect(zoomed(page)).toBeVisible();
      await hand[end]({ id: C });
      await finishHeldMotions(page, PAGE_REFRAME);
      const before = await boxOf(artwork(page));

      await hand.move({ id: C, across: FLICK_PX });

      await page.clock.resume();
      await framesPassed(page);
      expect((await boxOf(artwork(page))).x).toBe(before.x);
    },
  );
}
