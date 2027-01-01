import { setTimeout as delay } from "node:timers/promises";

import type { CDPSession, Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import { realDoubleTap } from "./double-tap.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  ANDROID_FAST_SPATIAL_MS,
  finishHeldMotions,
  forgetPlayedMotions,
  notePlayedMotions,
  type PlayedMotion,
  playedMotions,
} from "./played-motion.ts";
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
  waitForTheBook,
} from "./reader-book.ts";
import { stopTheClock } from "./stopped-clock.ts";
import {
  dispatchTaps,
  fingerOn,
  type Point,
  twoFingersOn,
} from "./touch-finger.ts";

const PAGE_REFRAME = "reader-page-reframe";
const PAGES_ARRIVE = "reader-pages-arrive";
const IOS_MOVE_MS = 300;
const PART_WAY_MS = 40;
const BEFORE_THE_START_MS = -1;
const FRAMES_BEFORE_THE_START_MS = -50;
const NEAR_PX = 2;
const SAME_PLACE_PX = 0.6;
const NEAR_SHARE = 0.005;
const CPU_SLOWDOWN = 4;
const DRAG = { x: -40, y: -60 };
const DRAG_STEPS = 6;
const SWIPE_PX = -160;
const PAST_DOUBLE_TAP_MS = 400;
const SIDEWAYS = { width: 844, height: 390 };
const ZOOMS_WATCHED = 5;
const BOUNCE_SHARE = 0.12;
const TOUCH_EVERY_MS = 10;
const TOUCHES_IN_A_FLICK = 8;
const HELD_STILL_MS = 120;
const DOWN_THE_SCREEN = { x: 0, y: 1_000 };
const ON_ITS_SIDE = { width: 844, height: 390 };
const UP_THE_SCREEN = { x: 0, y: -1_000 };
const FAST_ASIDE = { x: -3_000, y: 0 };
const FAST_DOWN = { x: 0, y: 4_000 };
/** What the browser takes from a finger's way before it scrolls. */
const TOUCH_SLOP_PX = 15;
const GLIDE_TOLERANCE_SHARE = 0.15;
const LEAST_GLIDE_PX = 100;
const PART_OF_A_GLIDE_PX = 20;
const STILL_FRAMES = 12;
/** Slow enough for a busy machine to draw a zoom at several sizes on its way. */
const SLOW_MOTION = 0.05;
const INTO_A_GLIDE_MS = 100;
const PAST_A_GLIDE_MS = 2_000;

type Place = readonly [
  left: number,
  top: number,
  width: number,
  height: number,
];

interface WidthSeen {
  readonly drawn: number;
  readonly laidOut: number;
}

let systemMotions: FakeChannel<boolean> | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => readerBook(NOT_STARTED),
    watchSystemReducedMotion: (channel) => {
      systemMotions = channel;
      return null;
    },
  } satisfies FakeBackend,
});

function reader(page: Page): Locator {
  return page.locator("[data-shown-page]");
}

function artwork(page: Page, number: number): Locator {
  return page.locator(
    `[data-shown-page] img[alt="Page ${String(number)}"][data-decoded]`,
  );
}

interface Opening {
  readonly look?: object;
  readonly direction?: ReadingDirection;
  readonly held?: boolean;
}

async function openReader(
  page: Page,
  { look = {}, direction = "leftToRight", held = true }: Opening = {},
): Promise<void> {
  await notePlayedMotions(page, { held });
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
  await finishHeldMotions(page, PAGES_ARRIVE);
  await hideControls(page);
}

async function hideControls(page: Page): Promise<void> {
  if (
    await page.getByRole("button", { name: "Hide the controls" }).isVisible()
  ) {
    await page.keyboard.press("m");
  }
  await expect(
    page.getByRole("button", { name: "Show the controls" }),
  ).toBeVisible();
  await framesPassed(page);
}

async function pointAt(
  page: Page,
  across: number,
  down: number,
): Promise<Point> {
  const { x, y, width, height } = await boxOf(reader(page));
  return { x: x + width * across, y: y + height * down };
}

/** Taps twice with real touches in Chromium, and with a finger's events in WebKit, whose taps from Playwright come too far apart to pair. */
async function doubleTap(page: Page, { x, y }: Point): Promise<void> {
  if (page.context().browser()?.browserType().name() === "chromium") {
    await realDoubleTap(page, { x, y });
    return;
  }
  await dispatchTaps(page, { x, y });
}

async function openSettings(page: Page): Promise<Locator> {
  await page.keyboard.press("m");
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await settle(sheet);
  return sheet;
}

async function rotateOnce(page: Page): Promise<void> {
  const sheet = await openSettings(page);
  await sheet.getByRole("button", { name: "Rotate", exact: true }).click();
  await expect(artwork(page, 1)).toHaveCSS("rotate", "90deg");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await pageGrownBack(page);
  await finishHeldMotions(page, PAGE_REFRAME);
  await hideControls(page);
}

/** A second double tap soon after the first is no third tap of it once the first one's window has passed. */
async function waitPastDoubleTap(page: Page): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise((past) => {
        setTimeout(past, ms);
      }),
    PAST_DOUBLE_TAP_MS,
  );
}

function zoomed(page: Page): Locator {
  return page.getByText(/^200%/u);
}

async function zoomIn(page: Page, at: Point): Promise<void> {
  await doubleTap(page, at);
  await expect(zoomed(page)).toBeVisible();
  await framesPassed(page);
}

async function zoomOut(page: Page, at: Point): Promise<void> {
  await doubleTap(page, at);
  await expect(zoomed(page)).toBeHidden();
  await framesPassed(page);
}

async function placesOf(
  page: Page,
  numbers: readonly number[],
): Promise<Place[]> {
  return Promise.all(
    numbers.map((number) =>
      artwork(page, number).evaluate((image): Place => {
        const { x, y, width, height } =
          image.parentElement?.getBoundingClientRect() ?? new DOMRect();
        return [x, y, width, height];
      }),
    ),
  );
}

async function placeOf(page: Page, number = 1): Promise<Place> {
  const [place] = await placesOf(page, [number]);
  if (place === undefined) {
    throw new Error("the page is not drawn");
  }
  return place;
}

function expectPlaces(
  found: readonly Place[],
  wanted: readonly Place[],
  within = NEAR_PX,
): void {
  expect(found).toHaveLength(wanted.length);
  found.forEach((place, page) => {
    place.forEach((value, side) => {
      expect(
        Math.abs(value - Number(wanted[page]?.[side])),
        `${JSON.stringify(found)} against ${JSON.stringify(wanted)}`,
      ).toBeLessThanOrEqual(within);
    });
  });
}

/** Which point of a page is drawn at a point of the screen, as shares of the page from its top left. */
function shareUnder([x, y, width, height]: Place, at: Point): Point {
  return { x: (at.x - x) / width, y: (at.y - y) / height };
}

function expectSameShare(found: Point, wanted: Point): void {
  expect(Math.abs(found.x - wanted.x)).toBeLessThan(NEAR_SHARE);
  expect(Math.abs(found.y - wanted.y)).toBeLessThan(NEAR_SHARE);
}

async function reduceMotion(
  page: Page,
  reducedMotion: "reduce" | "no-preference",
): Promise<void> {
  await page.emulateMedia({ reducedMotion });
  await expect
    .poll(() =>
      page.evaluate(
        (wanted) => matchMedia(`(prefers-reduced-motion: ${wanted})`).matches,
        reducedMotion,
      ),
    )
    .toBe(true);
  await framesPassed(page);
}

async function holdMotionAt(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    ({ id, at }) => {
      for (const motion of document.getAnimations()) {
        if (motion.id === id) {
          motion.currentTime = at;
        }
      }
    },
    { id: PAGE_REFRAME, at: ms },
  );
}

function motionsLeft(page: Page): Promise<number> {
  return page.evaluate(
    (id) =>
      document.getAnimations().filter((motion) => motion.id === id).length,
    PAGE_REFRAME,
  );
}

async function finish(page: Page): Promise<void> {
  await finishHeldMotions(page, PAGE_REFRAME);
  await framesPassed(page);
  expect(await motionsLeft(page)).toBe(0);
}

declare global {
  interface Window {
    widthsDrawn?: number[];
  }
}

/** Starts every zoom's move a few frames before its beginning, as WebKit at times does for one, and lets it play on from there. */
async function startMovesEarly(page: Page): Promise<void> {
  await page.evaluate(
    ({ id, at }) => {
      const { animate } = Element.prototype as {
        animate: (
          this: Element,
          ...args: Parameters<Element["animate"]>
        ) => Animation;
      };
      Element.prototype.animate = function early(frames, options) {
        const motion = animate.call(this, frames, options);
        if (motion.id === id) {
          motion.currentTime = at;
        }
        return motion;
      };
    },
    { id: PAGE_REFRAME, at: FRAMES_BEFORE_THE_START_MS },
  );
}

/** Notes how wide the page is in every frame drawn since the last tap, read once the frame's own work is done, as a frame's start still shows what the tap laid out. */
async function noteWidthsDrawn(page: Page): Promise<void> {
  await page.evaluate(() => {
    let taps = 0;
    const drawn = new MessageChannel();
    addEventListener("click", () => {
      taps += 1;
      window.widthsDrawn = [];
    });
    drawn.port1.onmessage = ({ data }) => {
      const box = document.querySelector(
        '[data-shown-page] img[alt="Page 1"]',
      )?.parentElement;
      if (data === taps && box !== null && box !== undefined) {
        window.widthsDrawn?.push(box.getBoundingClientRect().width);
      }
    };
    const eachFrame = () => {
      drawn.port2.postMessage(taps);
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
  });
}

async function widthsDrawnAfter(
  page: Page,
  tapTwice: () => Promise<void>,
): Promise<number[]> {
  await tapTwice();
  await waitPastDoubleTap(page);
  await expect.poll(() => motionsLeft(page)).toBe(0);
  await framesPassed(page);
  return page.evaluate(() => window.widthsDrawn ?? []);
}

/** The most a page meant to grow is ever narrower than in the frame before, as a share of that frame. */
function largestStepBack(widths: readonly number[]): number {
  return Math.max(
    ...widths.map((width, frame) => 1 - (widths[frame + 1] ?? width) / width),
  );
}

function movedProperties({ from, to }: PlayedMotion): string[] {
  return [...new Set([...Object.keys(from), ...Object.keys(to)])].filter(
    (name) => from[name] !== to[name],
  );
}

async function expectAtFit(page: Page, fitted: Place): Promise<void> {
  await expect(zoomed(page)).toBeHidden();
  expectPlaces([await placeOf(page)], [fitted], SAME_PLACE_PX);
}

test.describe("a double tap on a phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform === undefined, "a phone's own motion");
    systemMotions = undefined;
  });

  test("grows the page about the finger from where it stands, moving nothing but a transform", async ({
    page,
    platform,
  }) => {
    await openReader(page);
    const at = await pointAt(page, 0.4, 0.45);
    const fitted = await placeOf(page);

    await zoomIn(page, at);

    const played = await playedMotions(page, PAGE_REFRAME);
    expect(played).toHaveLength(1);
    expect(played[0]?.ms).toBe(
      platform === "android" ? ANDROID_FAST_SPATIAL_MS : IOS_MOVE_MS,
    );
    expect(
      played.flatMap((motion) => [
        ...Object.keys(motion.from),
        ...Object.keys(motion.to),
      ]),
    ).not.toContain("transformOrigin");
    for (const name of played.flatMap(movedProperties)) {
      expect(["translate", "scale"]).toContain(name);
    }
    const start = await placeOf(page);
    expectPlaces([start], [fitted]);
    await holdMotionAt(page, PART_WAY_MS);
    const partWay = await placeOf(page);
    expect(partWay[2]).toBeGreaterThan(fitted[2] + NEAR_PX);
    expectSameShare(shareUnder(partWay, at), shareUnder(fitted, at));

    await finish(page);
    const [left, top, width, height] = fitted;
    expectPlaces(
      [await placeOf(page)],
      [[2 * left - at.x, 2 * top - at.y, 2 * width, 2 * height]],
    );
  });

  test("draws the page where it stood in a frame before its move begins", async ({
    page,
  }) => {
    await openReader(page);
    const fitted = await placeOf(page);

    await zoomIn(page, await pointAt(page, 0.4, 0.45));
    await holdMotionAt(page, BEFORE_THE_START_MS);

    expectPlaces([await placeOf(page)], [fitted]);
  });

  test("never draws the page at the wrong size on the way in or out, and leaves no motion on it at rest", async ({
    page,
  }) => {
    await openReader(page, { held: false });
    await startMovesEarly(page);
    await noteWidthsDrawn(page);
    const at = await pointAt(page, 0.4, 0.45);
    const [, , fitted] = await placeOf(page);

    for (let zoom = 1; zoom <= ZOOMS_WATCHED; zoom += 1) {
      const growing = await widthsDrawnAfter(page, () => doubleTap(page, at));
      expect(largestStepBack(growing)).toBeLessThan(BOUNCE_SHARE);
      expect(growing.at(-1)).toBeCloseTo(2 * fitted, 0);

      const shrinking = await widthsDrawnAfter(page, () => doubleTap(page, at));
      expect(largestStepBack(shrinking.toReversed())).toBeLessThan(
        BOUNCE_SHARE,
      );
      expect(shrinking.at(-1)).toBeCloseTo(fitted, 0);
    }
  });

  test("brings the page back to fit from where it was panned to", async ({
    page,
  }) => {
    await openReader(page);
    const at = await pointAt(page, 0.4, 0.45);
    const fitted = await placeOf(page);
    await zoomIn(page, at);
    await finish(page);
    await reader(page).evaluate((element) => {
      element.scrollBy({ left: 30, top: 50, behavior: "instant" });
    });
    await waitPastDoubleTap(page);
    await forgetPlayedMotions(page);
    const panned = await placeOf(page);

    await zoomOut(page, await pointAt(page, 0.6, 0.6));

    expect(await playedMotions(page, PAGE_REFRAME)).toHaveLength(1);
    expectPlaces([await placeOf(page)], [panned]);
    await holdMotionAt(page, PART_WAY_MS);
    const partWay = await placeOf(page);
    expect(partWay[2]).toBeLessThan(panned[2] - NEAR_PX);
    expect(partWay[2]).toBeGreaterThan(fitted[2]);
    await finish(page);
    await expectAtFit(page, fitted);
  });

  test("draws the next page ahead only once the page rests at its fit", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android phones draw pages ahead");
    await openReader(page);
    const next = page.locator('img[alt="Page 2"]');
    await expect(next).toHaveCSS("visibility", "visible");
    const at = await pointAt(page, 0.5, 0.5);
    await zoomIn(page, at);
    await finish(page);
    await waitPastDoubleTap(page);

    await zoomOut(page, at);
    await waitPastDoubleTap(page);

    await expect(next).toHaveCSS("visibility", "hidden");
    await finish(page);
    await expect(next).toHaveCSS("visibility", "visible");
  });

  test("starts to grow the page in the frame that answers the second tap", async ({
    page,
  }) => {
    await openReader(page);
    await page.evaluate((id) => {
      let clicks = 0;
      const answered: string[] = [];
      Object.assign(window, { answeredWith: answered });
      addEventListener("click", () => {
        clicks += 1;
        if (clicks < 2) {
          return;
        }
        requestAnimationFrame(() => {
          setTimeout(() => {
            answered.push(
              ...(window.playedMotions ?? [])
                .map((motion) => motion.id)
                .filter((name) => name === id),
            );
          });
        });
      });
    }, PAGE_REFRAME);

    await zoomIn(page, await pointAt(page, 0.5, 0.5));

    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { answeredWith: string[] }).answeredWith,
        ),
      )
      .toEqual([PAGE_REFRAME]);
  });

  for (const {
    name,
    look,
    direction,
    isSideways = false,
    isRotated = false,
    numbers = [1],
  } of [
    { name: "a page fitted to the width", look: { fit: "width" } },
    { name: "a rotated page", isRotated: true },
    { name: "a cropped page", look: { cropsBorders: true } },
    { name: "a page read right to left", direction: "rightToLeft" },
    { name: "a page with the phone on its side", isSideways: true },
    {
      name: "two pages side by side",
      look: { layout: "two" },
      isSideways: true,
      numbers: [2, 3],
    },
    {
      name: "two pages side by side from right to left",
      look: { layout: "two" },
      direction: "rightToLeft",
      isSideways: true,
      numbers: [2, 3],
    },
  ] as const satisfies readonly (Opening & {
    readonly name: string;
    readonly isSideways?: boolean;
    readonly isRotated?: boolean;
    readonly numbers?: readonly number[];
  })[]) {
    test(`carries ${name} both ways and rests where it does without motion`, async ({
      page,
    }) => {
      if (isSideways) {
        await page.setViewportSize(SIDEWAYS);
      }
      await openReader(page, {
        ...(look === undefined ? {} : { look }),
        ...(direction === undefined ? {} : { direction }),
      });
      if (numbers.length > 1) {
        await page.keyboard.press(
          direction === "rightToLeft" ? "ArrowLeft" : "ArrowRight",
        );
        await expect(artwork(page, 2)).toBeVisible();
        await framesPassed(page);
      }
      if (isRotated) {
        await rotateOnce(page);
      }
      const at = await pointAt(page, 0.55, 0.4);
      await reduceMotion(page, "reduce");
      const fitted = await placesOf(page, numbers);
      await zoomIn(page, at);
      const rested = await placesOf(page, numbers);
      await waitPastDoubleTap(page);
      await zoomOut(page, at);
      const back = await placesOf(page, numbers);
      await waitPastDoubleTap(page);
      await reduceMotion(page, "no-preference");
      await forgetPlayedMotions(page);

      await zoomIn(page, at);
      expect(await playedMotions(page, PAGE_REFRAME)).toHaveLength(
        numbers.length,
      );
      expectPlaces(await placesOf(page, numbers), back);
      await finish(page);
      expectPlaces(await placesOf(page, numbers), rested, SAME_PLACE_PX);
      await waitPastDoubleTap(page);
      await zoomOut(page, at);
      expectPlaces(await placesOf(page, numbers), rested);
      await finish(page);
      expectPlaces(await placesOf(page, numbers), back, SAME_PLACE_PX);
      expect(back.map(([, , width]) => Math.round(width))).toEqual(
        fitted.map(([, , width]) => Math.round(width)),
      );
    });
  }

  for (const [name, hold] of [
    [
      "under reduced motion",
      (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
    ],
    [
      "with Reader controls off",
      (page: Page) =>
        page.addInitScript((key) => {
          localStorage.setItem(key, "reader");
        }, ANIMATIONS_PREFERENCE_KEY),
    ],
    ["once the phone removes animations", undefined],
  ] as const) {
    test(`zooms at once both ways ${name}`, async ({ page, platform }) => {
      test.skip(
        hold === undefined && platform !== "android",
        "Android's Remove animations",
      );
      await hold?.(page);
      await openReader(page);
      if (hold === undefined) {
        await expect.poll(() => systemMotions).toBeDefined();
        await systemMotions?.send(true);
        await expect(page.locator(":root")).toHaveAttribute(
          "data-system-motion",
          "removed",
        );
      }
      const at = await pointAt(page, 0.5, 0.5);
      const fitted = await placeOf(page);
      await zoomIn(page, at);
      expect((await placeOf(page))[2]).toBeCloseTo(2 * fitted[2], 0);
      await waitPastDoubleTap(page);
      await zoomOut(page, at);
      await expectAtFit(page, fitted);
      expect(await playedMotions(page, PAGE_REFRAME)).toEqual([]);
    });
  }

  test("zooms at once with the keys, the wheel and a mouse", async ({
    page,
    platform,
  }) => {
    const command = platform === "ios" ? "Meta" : "Control";
    await openReader(page);
    const at = await pointAt(page, 0.5, 0.5);
    await page.keyboard.press(`${command}+=`);
    await expect(page.getByText(/^125%/u)).toBeVisible();
    await page.keyboard.press(`${command}+0`);
    await expect(page.getByText(/^125%/u)).toBeHidden();
    await reader(page).dispatchEvent("wheel", { ctrlKey: true, deltaY: -1 });
    await expect(page.getByText(/^125%/u)).toBeVisible();
    await page.keyboard.press(`${command}+0`);
    await page.mouse.dblclick(at.x, at.y);
    await expect(zoomed(page)).toBeVisible();
    await framesPassed(page);
    await page.mouse.dblclick(at.x, at.y);
    await expect(zoomed(page)).toBeHidden();
    await framesPassed(page);
    expect(await playedMotions(page, PAGE_REFRAME)).toEqual([]);
  });

  test("hands a page still growing to the finger that lands on it, where it is drawn", async ({
    page,
    browserName,
  }) => {
    await openReader(page);
    await zoomIn(page, await pointAt(page, 0.4, 0.45));
    await holdMotionAt(page, PART_WAY_MS);
    const drawn = await placeOf(page);
    const landed = await pointAt(page, 0.6, 0.6);
    const under = shareUnder(drawn, landed);

    const finger = await fingerOn(page, browserName, landed, {
      steps: DRAG_STEPS,
      afterEachMove: () => framesPassed(page),
    });
    await framesPassed(page);
    expectPlaces([await placeOf(page)], [drawn]);
    await holdMotionAt(page, PART_WAY_MS);
    expectSameShare(shareUnder(await placeOf(page), landed), under);

    await finger.to(DRAG.x, DRAG.y);
    await framesPassed(page);
    const dragged = { x: landed.x + DRAG.x, y: landed.y + DRAG.y };
    expectSameShare(shareUnder(await placeOf(page), dragged), under);
    await finish(page);
    expectSameShare(shareUnder(await placeOf(page), dragged), under);
    await finger.release();
    await framesPassed(page);
    expectSameShare(shareUnder(await placeOf(page), dragged), under);
    await expect(zoomed(page)).toBeVisible();
    await waitPastDoubleTap(page);
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
  });

  test("brings a page still growing back to fit on another double tap", async ({
    page,
  }) => {
    await openReader(page);
    const at = await pointAt(page, 0.4, 0.45);
    const fitted = await placeOf(page);
    await zoomIn(page, at);
    await holdMotionAt(page, PART_WAY_MS);
    await waitPastDoubleTap(page);
    const drawn = await placeOf(page);

    await zoomOut(page, at);

    expectPlaces([await placeOf(page)], [drawn]);
    await finish(page);
    await expectAtFit(page, fitted);
  });

  test("grows a page still on its way back to fit about the finger", async ({
    page,
  }) => {
    await openReader(page);
    await zoomIn(page, await pointAt(page, 0.4, 0.45));
    await finish(page);
    await waitPastDoubleTap(page);
    await zoomOut(page, await pointAt(page, 0.4, 0.45));
    await holdMotionAt(page, PART_WAY_MS);
    await waitPastDoubleTap(page);
    const drawn = await placeOf(page);
    const at = await pointAt(page, 0.55, 0.55);
    const under = shareUnder(drawn, at);

    await zoomIn(page, at);

    expectPlaces([await placeOf(page)], [drawn]);
    await finish(page);
    expectSameShare(shareUnder(await placeOf(page), at), under);
  });

  test("keeps the point tapped twice when another finger lands before the zoom is drawn", async ({
    page,
  }) => {
    await openReader(page);
    await zoomIn(page, await pointAt(page, 0.4, 0.45));
    await finish(page);
    await waitPastDoubleTap(page);
    await zoomOut(page, await pointAt(page, 0.4, 0.45));
    await holdMotionAt(page, PART_WAY_MS);
    await waitPastDoubleTap(page);
    const at = await pointAt(page, 0.55, 0.55);
    const under = shareUnder(await placeOf(page), at);

    await dispatchTaps(page, at, { landing: await pointAt(page, 0.2, 0.3) });
    await expect(zoomed(page)).toBeVisible();
    await framesPassed(page);

    await finish(page);
    expectSameShare(shareUnder(await placeOf(page), at), under);
  });

  for (const way of ["growing", "shrinking"] as const) {
    test(`turns from a page still ${way} to the next one at its fit`, async ({
      page,
    }) => {
      await openReader(page);
      const at = await pointAt(page, 0.4, 0.45);
      const fitted = await placeOf(page);
      await zoomIn(page, at);
      if (way === "shrinking") {
        await finish(page);
        await waitPastDoubleTap(page);
        await zoomOut(page, at);
      }
      await holdMotionAt(page, PART_WAY_MS);

      await page.keyboard.press("ArrowRight");

      await expect(artwork(page, 2)).toBeVisible();
      await framesPassed(page);
      expect(await motionsLeft(page)).toBe(0);
      expectPlaces([await placeOf(page, 2)], [fitted], SAME_PLACE_PX);
      await page.keyboard.press("ArrowLeft");
      await expect(artwork(page, 1)).toBeVisible();
      await framesPassed(page);
      await expectAtFit(page, fitted);
    });
  }

  test("turns the page under a finger that swipes while it shrinks back", async ({
    page,
    browserName,
  }) => {
    await openReader(page, { look: { pageTurn: "slide" }, held: false });
    const at = await pointAt(page, 0.5, 0.5);
    await zoomIn(page, at);
    await waitPastDoubleTap(page);
    await zoomOut(page, at);

    const finger = await fingerOn(page, browserName, at, {
      steps: DRAG_STEPS,
    });
    await finger.to(SWIPE_PX);
    await finger.release();

    await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
      "aria-valuetext",
      /^Page 2 of/u,
    );
    await expect.poll(() => motionsLeft(page)).toBe(0);
  });

  test("follows the keys from a page still growing", async ({
    page,
    platform,
  }) => {
    await openReader(page);
    const fitted = await placeOf(page);
    await zoomIn(page, await pointAt(page, 0.5, 0.5));
    await holdMotionAt(page, PART_WAY_MS);

    await page.keyboard.press(platform === "ios" ? "Meta+0" : "Control+0");

    await expect(zoomed(page)).toBeHidden();
    await framesPassed(page);
    expect(await motionsLeft(page)).toBe(0);
    await expectAtFit(page, fitted);
  });

  test("keeps the middle of a page still growing when the phone turns", async ({
    page,
  }) => {
    await openReader(page);
    const at = await pointAt(page, 0.5, 0.45);
    const middleShare = async (): Promise<Point> =>
      shareUnder(await placeOf(page), await pointAt(page, 0.5, 0.5));
    await zoomIn(page, at);
    await finish(page);
    const portrait = await middleShare();
    await waitPastDoubleTap(page);
    await zoomOut(page, at);
    await finish(page);
    await waitPastDoubleTap(page);
    await zoomIn(page, at);
    await holdMotionAt(page, PART_WAY_MS);

    await page.setViewportSize(SIDEWAYS);

    await expect
      .poll(async () => (await boxOf(reader(page))).width)
      .toBe(SIDEWAYS.width);
    await framesPassed(page);
    await finish(page);
    await expect(zoomed(page)).toBeVisible();
    const down = Math.abs((await middleShare()).y - portrait.y);
    expect(down).toBeLessThan(0.02);
  });

  test("rests at a fit chosen while the page grows", async ({ page }) => {
    await openReader(page);
    const { width } = await boxOf(reader(page));
    await zoomIn(page, await pointAt(page, 0.5, 0.5));
    await holdMotionAt(page, PART_WAY_MS);
    const sheet = await openSettings(page);

    const fit = sheet.getByRole("combobox", { name: "Fit page to" });
    await fit.click();
    await page.getByRole("option", { name: "Width" }).click();
    await expect(fit).toHaveText(/Width/u);
    await framesPassed(page);
    await finish(page);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await expect(zoomed(page)).toBeVisible();
    await expect
      .poll(async () => (await placeOf(page))[2])
      .toBeCloseTo(2 * width, 0);
  });

  test("leaves the book from a page still growing", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    await openReader(page);
    await zoomIn(page, await pointAt(page, 0.5, 0.5));
    await holdMotionAt(page, PART_WAY_MS);
    await page.keyboard.press("m");

    await pressControl(page.getByRole("link", { name: /^Back to /u }));

    await expect(page.getByRole("button", { name: READER_MORE })).toBeHidden();
    await expect.poll(() => motionsLeft(page)).toBe(0);
    expect(errors).toEqual([]);
  });
});

test.describe("a double tap under real touches", { tag: "@native" }, () => {
  test.skip(
    ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
    "real touches go through Chromium's DevTools protocol on a touch screen",
  );
  test.beforeEach(({ platform }) => {
    test.skip(platform === undefined, "a phone's own motion");
  });

  /** Notes, on every frame, how wide the page is drawn and how wide it is laid out. */
  async function watchWidths(page: Page): Promise<void> {
    await artwork(page, 1).evaluate((image) => {
      const widths: WidthSeen[] = [];
      Object.assign(window, { widthsSeen: widths });
      const look = (): void => {
        const box = image.parentElement;
        if (box !== null) {
          widths.push({
            drawn: box.getBoundingClientRect().width,
            laidOut: box.offsetWidth,
          });
        }
        requestAnimationFrame(look);
      };
      look();
    });
  }

  async function widthsSeen(page: Page): Promise<WidthSeen[]> {
    return page.evaluate(() => {
      const seen = window as unknown as { widthsSeen: WidthSeen[] };
      return seen.widthsSeen.splice(0);
    });
  }

  async function slowed(page: Page): Promise<CDPSession> {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", {
      rate: CPU_SLOWDOWN,
    });
    return session;
  }

  for (const isSlow of [false, true]) {
    const phone = isSlow ? "a slow phone" : "a phone";

    test(`passes through the sizes between on ${phone}, laying the page out once`, async ({
      page,
    }) => {
      await openReader(page, { held: false });
      if (isSlow) {
        await slowed(page);
      }
      const at = await pointAt(page, 0.5, 0.5);
      const [, , fitted] = await placeOf(page);
      const session = await page.context().newCDPSession(page);
      await session.send("Animation.enable");
      await watchWidths(page);
      for (const zoom of [zoomIn, zoomOut]) {
        await session.send("Animation.setPlaybackRate", {
          playbackRate: SLOW_MOTION,
        });
        await zoom(page, at);
        const seen: WidthSeen[] = [];
        await expect
          .poll(async () => {
            seen.push(...(await widthsSeen(page)));
            const between = seen
              .map(({ drawn }) => drawn)
              .filter(
                (drawn) => drawn > fitted + NEAR_PX && drawn < 2 * fitted - 2,
              );
            return new Set(between).size;
          })
          .toBeGreaterThan(1);
        await session.send("Animation.setPlaybackRate", { playbackRate: 1 });
        await expect.poll(() => motionsLeft(page)).toBe(0);
        await framesPassed(page);
        seen.push(...(await widthsSeen(page)));
        expect(
          [...new Set(seen.map(({ laidOut }) => laidOut))].length,
        ).toBeLessThanOrEqual(2);
        await waitPastDoubleTap(page);
      }
    });

    test(`keeps the page under a finger that pans at once on ${phone}`, async ({
      page,
      browserName,
    }) => {
      await openReader(page, { held: false });
      if (isSlow) {
        await slowed(page);
      }
      const at = await pointAt(page, 0.5, 0.5);
      await doubleTap(page, at);
      const finger = await fingerOn(page, browserName, at, {
        steps: DRAG_STEPS,
        afterEachMove: () => framesPassed(page),
      });
      const before = await placeOf(page);
      await finger.to(DRAG.x, DRAG.y);
      await expect.poll(() => motionsLeft(page)).toBe(0);
      await framesPassed(page);
      const under = finger.at();
      expectSameShare(
        shareUnder(await placeOf(page), under),
        shareUnder(before, at),
      );
      await finger.release();
      await expect(zoomed(page)).toBeVisible();
    });
  }

  test("lets two fingers pinch a page still growing", async ({ page }) => {
    await openReader(page, { held: true });
    await zoomIn(page, await pointAt(page, 0.5, 0.5));
    await holdMotionAt(page, PART_WAY_MS);
    const middle = await pointAt(page, 0.5, 0.5);

    const caught = (await placeOf(page))[2];
    const fingers = await twoFingersOn(page, middle, 60);
    await fingers.spreadTo(150);
    const growing = (await placeOf(page))[2];
    await fingers.release();
    await finish(page);

    expect(growing).toBeGreaterThan(caught * 1.5);
    expect((await placeOf(page))[2]).toBeCloseTo(growing, 0);
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
  });

  /** Flicks at a set speed, whatever the machine does, since each touch says when it was made. */
  async function flick(
    page: Page,
    from: Point,
    speed: Point,
    {
      heldStillMs = 0,
      onceDown,
    }: {
      readonly heldStillMs?: number;
      readonly onceDown?: () => Promise<void>;
    } = {},
  ): Promise<void> {
    const session = await page.context().newCDPSession(page);
    let startedAt = Date.now();
    const sent: Promise<unknown>[] = [];
    const touch = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      afterMs: number,
      movedMs = afterMs,
    ): Promise<void> => {
      await delay(Math.max(0, startedAt + afterMs - Date.now()));
      sent.push(
        session.send("Input.dispatchTouchEvent", {
          type,
          timestamp: (startedAt + afterMs) / 1_000,
          touchPoints:
            type === "touchEnd"
              ? []
              : [
                  {
                    x: from.x + (speed.x * movedMs) / 1_000,
                    y: from.y + (speed.y * movedMs) / 1_000,
                  },
                ],
        }),
      );
    };
    await touch("touchStart", 0);
    if (onceDown !== undefined) {
      await Promise.all(sent);
      await onceDown();
      startedAt = Date.now();
    }
    for (let move = 1; move <= TOUCHES_IN_A_FLICK; move += 1) {
      await touch("touchMove", move * TOUCH_EVERY_MS);
    }
    await touch(
      "touchEnd",
      TOUCHES_IN_A_FLICK * TOUCH_EVERY_MS + 1 + heldStillMs,
    );
    await Promise.all(sent);
    await session.detach();
  }

  /** Waits until the page is drawn in one place for several frames, and says where. */
  async function placeAtRest(page: Page): Promise<Place> {
    await artwork(page, 1).evaluate(
      (image, wanted) =>
        new Promise<void>((rested) => {
          let last = "";
          let still = 0;
          const look = (): void => {
            const box = image.parentElement?.getBoundingClientRect();
            const place = JSON.stringify(box);
            still = place === last ? still + 1 : 0;
            last = place;
            if (still === wanted) {
              rested();
              return;
            }
            requestAnimationFrame(look);
          };
          look();
        }),
      STILL_FRAMES,
    );
    return placeOf(page);
  }

  /** Waits, frame by frame, until the zoom's own motion is over. */
  async function motionOver(page: Page): Promise<void> {
    await artwork(page, 1).evaluate(
      () =>
        new Promise<void>((over) => {
          const look = (): void => {
            if (document.getAnimations().length > 0) {
              requestAnimationFrame(look);
              return;
            }
            over();
          };
          look();
        }),
    );
  }

  /** Zooms in low on the page, which leaves it the most room to be moved down. */
  async function zoomInLow(page: Page): Promise<Point> {
    const at = await pointAt(page, 0.5, 0.8);
    await doubleTap(page, at);
    return at;
  }

  async function topAfter(page: Page, ms: number): Promise<number> {
    await page.clock.runFor(ms);
    const [, top] = await placeOf(page);
    return top;
  }

  /** Lands a finger on a page still growing and flicks once it has grown, so that only the glide is left to move it, and holds the glide part of the way by the page's own clock, which moves on only between touches. */
  async function flickOnceGrown(page: Page): Promise<void> {
    await page.clock.install();
    await page.clock.resume();
    await openReader(page, { held: false });
    const session = await page.context().newCDPSession(page);
    const touchAfter = (type: "touchStart" | "touchMove", ms: number) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: [{ x: at.x, y: at.y + (DOWN_THE_SCREEN.y * ms) / 1_000 }],
      });
    await stopTheClock(page);
    const at = await zoomInLow(page);
    await touchAfter("touchStart", 0);
    await expect(zoomed(page)).toBeVisible();
    await expect.poll(() => motionsLeft(page)).toBe(0);
    for (let move = 1; move <= TOUCHES_IN_A_FLICK; move += 1) {
      await page.clock.runFor(TOUCH_EVERY_MS);
      await touchAfter("touchMove", move * TOUCH_EVERY_MS);
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await session.detach();
    const flickedTo = await topAfter(page, 0);
    const glidedTo = await topAfter(page, INTO_A_GLIDE_MS);
    expect(glidedTo).toBeGreaterThan(flickedTo + PART_OF_A_GLIDE_PX);
  }

  async function topAfterGliding(page: Page): Promise<number> {
    await flickOnceGrown(page);
    return topAfter(page, PAST_A_GLIDE_MS);
  }

  for (const isSlow of [false, true]) {
    test(`glides on after a flick made on the way to the zoom on ${isSlow ? "a slow phone" : "a phone"}, as far as once it rests`, async ({
      page,
    }) => {
      const topAfterFlick = async (
        made: "early" | "atRest",
        heldStillMs = 0,
      ): Promise<number> => {
        await openReader(page, { held: false });
        const session = isSlow ? await slowed(page) : undefined;
        const at = await zoomInLow(page);
        if (made === "atRest") {
          await expect(zoomed(page)).toBeVisible();
          await placeAtRest(page);
          await waitPastDoubleTap(page);
        }
        await flick(page, at, DOWN_THE_SCREEN, { heldStillMs });
        const [, top] = await placeAtRest(page);
        await session?.detach();
        return top;
      };

      const followed = await topAfterFlick("early", HELD_STILL_MS);
      const early = await topAfterFlick("early");
      const atRest = await topAfterFlick("atRest");

      const glided = early - followed;
      expect(glided).toBeGreaterThan(LEAST_GLIDE_PX);
      expect(Math.abs(early - atRest)).toBeLessThan(
        TOUCH_SLOP_PX + glided * GLIDE_TOLERANCE_SHARE,
      );
    });
  }

  for (const [edge, speed] of [
    ["side", FAST_ASIDE],
    ["top", FAST_DOWN],
  ] as const) {
    test(`stops a fast flick at the page's ${edge} and stays on the page`, async ({
      page,
    }) => {
      await openReader(page, { held: false });
      const at = await pointAt(page, 0.5, 0.5);
      await doubleTap(page, at);

      await flick(page, at, speed);

      const [left, top, width] = await placeAtRest(page);
      const screen = await boxOf(reader(page));
      if (edge === "side") {
        expect(left + width).toBeCloseTo(screen.x + screen.width, 0);
      } else {
        expect(top).toBeCloseTo(screen.y, 0);
      }
      await expect(zoomed(page)).toBeVisible();
    });
  }

  /** Keeps the browser's own click of the next touch from the page, as Chromium sends one for a touch that stops a glide only when a busy machine made the flick too slow for a fling. */
  async function withholdClickOfNextTouch(page: Page): Promise<void> {
    await page.evaluate(() => {
      addEventListener(
        "pointerdown",
        ({ pointerId }) => {
          addEventListener(
            "click",
            (event) => {
              if (
                event instanceof PointerEvent &&
                event.pointerId === pointerId
              ) {
                event.stopImmediatePropagation();
              }
            },
            { capture: true },
          );
        },
        { capture: true, once: true },
      );
    });
  }

  test("stops a glide under the next touch, which does nothing else", async ({
    page,
  }) => {
    const unstopped = await topAfterGliding(page);
    await flickOnceGrown(page);
    const [, glidedTo] = await placeOf(page);

    const side = await pointAt(page, 0.95, 0.5);
    await page.touchscreen.tap(side.x, side.y);

    const top = await topAfter(page, PAST_A_GLIDE_MS);
    expect(top).toBeCloseTo(glidedTo, 0);
    expect(top).toBeLessThan(unstopped - PART_OF_A_GLIDE_PX);
    await expect(zoomed(page)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
  });

  test("leaves the page where a flick ends once motion is reduced", async ({
    page,
  }) => {
    await openReader(page, { held: false });
    const at = await zoomInLow(page);
    let before = 0;

    await flick(page, at, DOWN_THE_SCREEN, {
      onceDown: async () => {
        await reduceMotion(page, "reduce");
        await motionOver(page);
        [, before] = await placeAtRest(page);
      },
    });

    const [, top] = await placeAtRest(page);
    const flicked =
      (DOWN_THE_SCREEN.y * TOUCHES_IN_A_FLICK * TOUCH_EVERY_MS) / 1_000;
    expect(Math.abs(top - before - flicked)).toBeLessThan(NEAR_PX);
  });

  test("ends a glide under a key that leaves the page shown", async ({
    page,
  }) => {
    const unstopped = await topAfterGliding(page);
    await flickOnceGrown(page);
    const [, glidedTo] = await placeOf(page);

    await page.keyboard.press("m");

    const top = await topAfter(page, PAST_A_GLIDE_MS);
    expect(top).toBeCloseTo(glidedTo, 0);
    expect(top).toBeLessThan(unstopped - PART_OF_A_GLIDE_PX);
  });

  test("starts a page turned to during a glide at its top", async ({
    page,
  }) => {
    await page.setViewportSize(ON_ITS_SIDE);
    await openReader(page, { look: { fit: "width" }, held: false });
    await doubleTap(page, await pointAt(page, 0.5, 0.5));
    await flick(page, await pointAt(page, 0.5, 0.9), UP_THE_SCREEN, {
      onceDown: () => motionOver(page),
    });

    await page
      .getByRole("button", { name: "Next page" })
      .first()
      .dispatchEvent("click");

    await expect(artwork(page, 2)).toBeVisible();
    await delay(HELD_STILL_MS);
    const [, top] = await placeOf(page, 2);
    expect(top).toBeCloseTo((await boxOf(reader(page))).y, 0);
  });

  test("ignores the click an iPhone sends for the touch that stops a glide", async ({
    page,
  }) => {
    await flickOnceGrown(page);
    const nextPage = page.getByRole("button", { name: "Next page" }).first();
    const side = await pointAt(page, 0.95, 0.5);
    await withholdClickOfNextTouch(page);
    await page.touchscreen.tap(side.x, side.y);

    await nextPage.dispatchEvent("click", { detail: 1 });
    await page.clock.runFor(PAST_DOUBLE_TAP_MS);
    await expect(zoomed(page)).toBeVisible();

    await page.clock.resume();
    await waitPastDoubleTap(page);
    await page.touchscreen.tap(side.x, side.y);
    await expect(artwork(page, 2)).toBeVisible();
  });

  test("follows a late click from a touch before the one that stops a glide", async ({
    page,
  }) => {
    await flickOnceGrown(page);
    const nextPage = page.getByRole("button", { name: "Next page" }).first();
    const side = await pointAt(page, 0.95, 0.5);
    await withholdClickOfNextTouch(page);
    await page.touchscreen.tap(side.x, side.y);

    await nextPage.evaluate((zone) =>
      zone.dispatchEvent(
        new PointerEvent("click", { bubbles: true, detail: 1, pointerId: 0 }),
      ),
    );

    await page.clock.resume();
    await expect(artwork(page, 2)).toBeVisible();
  });

  test("lets a screen reader turn the page after a drag stopped a glide", async ({
    page,
  }) => {
    await flickOnceGrown(page);
    await flick(page, await pointAt(page, 0.5, 0.8), DOWN_THE_SCREEN, {
      heldStillMs: HELD_STILL_MS,
    });
    await page.clock.resume();
    await placeAtRest(page);

    await page
      .getByRole("button", { name: "Next page" })
      .first()
      .dispatchEvent("click");

    await expect(artwork(page, 2)).toBeVisible();
  });
});
