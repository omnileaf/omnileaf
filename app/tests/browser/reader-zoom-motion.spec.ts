import type { CDPSession, Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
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
  readerBook,
  READER_MORE,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { fingerOn, type Point, twoFingersOn } from "./touch-finger.ts";

const PAGE_REFRAME = "reader-page-reframe";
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
const TAPPING_FINGERS = [11, 12];
const SWIPE_PX = -160;
const PAST_DOUBLE_TAP_MS = 400;
const SIDEWAYS = { width: 844, height: 390 };
const ZOOMS_WATCHED = 5;
const BOUNCE_SHARE = 0.12;

type Place = readonly [
  left: number,
  top: number,
  width: number,
  height: number,
];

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
      pageTurn: "instant",
      ...look,
    }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(artwork(page, 1)).toBeVisible();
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
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    return;
  }
  await dispatchTaps(page, { x, y });
}

/** Taps twice with a finger's events in one task, and has another finger land right after when told where, before any frame is drawn. */
async function dispatchTaps(
  page: Page,
  at: Point,
  { landing }: { readonly landing?: Point } = {},
): Promise<void> {
  await page.evaluate(
    ({ at, landing, ids }) => {
      const send = (type: string, { x, y }: Point, pointerId: number): void => {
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
      };
      for (const pointerId of ids) {
        for (const type of ["pointerdown", "pointerup", "click"]) {
          send(type, at, pointerId);
        }
      }
      if (landing !== undefined) {
        send("pointerdown", landing, Math.max(...ids) + 1);
      }
    },
    { at, landing, ids: TAPPING_FINGERS },
  );
}

async function openSettings(page: Page): Promise<Locator> {
  await page.keyboard.press("m");
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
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
    expect((await placeOf(page))[2]).toBeCloseTo(2 * width, 0);
  });

  test("leaves the book from a page still growing", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    await openReader(page);
    await zoomIn(page, await pointAt(page, 0.5, 0.5));
    await holdMotionAt(page, PART_WAY_MS);
    await page.keyboard.press("m");

    await page.getByRole("link", { name: /^Back to /u }).click();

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
      const widths: { drawn: number; laidOut: number }[] = [];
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

  async function widthsSeen(
    page: Page,
  ): Promise<{ drawn: number; laidOut: number }[]> {
    return page.evaluate(() => {
      const seen = window as unknown as {
        widthsSeen: { drawn: number; laidOut: number }[];
      };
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
      await watchWidths(page);
      for (const zoom of [zoomIn, zoomOut]) {
        await zoom(page, at);
        await expect.poll(() => motionsLeft(page)).toBe(0);
        await framesPassed(page);
        const seen = await widthsSeen(page);
        const between = seen.filter(
          ({ drawn }) => drawn > fitted + NEAR_PX && drawn < 2 * fitted - 2,
        );
        expect(between.length).toBeGreaterThan(1);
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

    const fingers = await twoFingersOn(page, middle, 60);
    await fingers.spreadTo(150);
    await fingers.release();

    expect(
      await page.evaluate(() => window.visualViewport?.scale ?? 1),
    ).toBeGreaterThan(1.2);
    await finish(page);
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
  });
});
