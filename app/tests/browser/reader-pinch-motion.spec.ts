import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import { realDoubleTap } from "./double-tap.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  markStripSeen,
  NOT_STARTED,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pressControl,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import {
  devToolsFinger,
  handOn,
  type Point,
  twoFingersOn,
} from "./touch-finger.ts";

const CLOSE_GAP = 60;
const OPEN_GAP = 150;
const LARGEST = 5;
const NEAR_PX = 2;
const NEAR_SHARE = 0.03;
/** How much of a pinch may go by before it counts as one. */
const SLOP_SHARE = 0.2;
const STEPS = 8;
const FIRST_FINGER = 1;
const SECOND_FINGER = 2;
const STILL_FRAMES = 12;
/** Slow enough for a whole pinch to pass while a sheet closes. */
const SLOWED = 0.02;
const PAST_DOUBLE_TAP_MS = 400;
const REAL_TOUCHES_ONLY =
  "real touches go through Chromium's DevTools protocol, and only Android leaves the pinch to the app";
const ON_ITS_SIDE = { width: 844, height: 390 };

interface Drawn {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Opening {
  readonly look?: object;
  readonly direction?: ReadingDirection;
  readonly isStrip?: boolean;
  readonly animationsOff?: string;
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

async function openReader(
  page: Page,
  {
    look = {},
    direction = "leftToRight",
    isStrip = false,
    animationsOff = "",
  }: Opening = {},
): Promise<void> {
  await markStripSeen(page, {
    ...(isStrip
      ? {}
      : { [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: direction }),
    [ANIMATIONS_PREFERENCE_KEY]: animationsOff,
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({ layout: "one", ...look }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  if (isStrip) {
    await expect(page.locator("[data-strip]")).toBeVisible();
  } else {
    await waitForTheBook(page);
  }
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeInViewport();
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
  const size = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  }));
  return { x: size.width * across, y: size.height * down };
}

/** Where a page is seen on the glass, whether the app or the browser made it larger. */
function drawnPage(page: Page, number = 1): Promise<Drawn> {
  return page.evaluate((shown) => {
    const box = document
      .querySelector(`main img[alt="Page ${String(shown)}"]`)
      ?.parentElement?.getBoundingClientRect();
    const view = window.visualViewport;
    if (box === undefined || view === null) {
      throw new Error("the page is not drawn");
    }
    return {
      left: (box.left - view.offsetLeft) * view.scale,
      top: (box.top - view.offsetTop) * view.scale,
      width: box.width * view.scale,
      height: box.height * view.scale,
    };
  }, number);
}

function shareUnder(drawn: Drawn, at: Point): Point {
  return {
    x: (at.x - drawn.left) / drawn.width,
    y: (at.y - drawn.top) / drawn.height,
  };
}

async function pinch(
  page: Page,
  at: Point,
  from: number,
  to: number,
): Promise<void> {
  const fingers = await twoFingersOn(page, at, from);
  await fingers.spreadTo(to);
  await fingers.release();
}

/** Watches the page's left edge and width on every frame until it has stood still, and says what was seen. */
async function untilStill(page: Page): Promise<Drawn[]> {
  return page.evaluate(
    (wanted) =>
      new Promise<Drawn[]>((rested) => {
        const seen: Drawn[] = [];
        let still = 0;
        const look = (): void => {
          const box = document
            .querySelector('main img[alt="Page 1"]')
            ?.parentElement?.getBoundingClientRect();
          const view = window.visualViewport;
          if (box !== undefined && view !== null) {
            const now = {
              left: (box.left - view.offsetLeft) * view.scale,
              top: (box.top - view.offsetTop) * view.scale,
              width: box.width * view.scale,
              height: box.height * view.scale,
            };
            still =
              JSON.stringify(now) === JSON.stringify(seen.at(-1))
                ? still + 1
                : 0;
            seen.push(now);
          }
          if (still === wanted) {
            rested(seen);
            return;
          }
          requestAnimationFrame(look);
        };
        look();
      }),
    STILL_FRAMES,
  );
}

async function rested(page: Page): Promise<Drawn> {
  const last = (await untilStill(page)).at(-1);
  if (last === undefined) {
    throw new Error("the page is not drawn");
  }
  return last;
}

function expectSamePlace(found: Drawn, wanted: Drawn): void {
  for (const side of ["left", "top", "width", "height"] as const) {
    expect(
      Math.abs(found[side] - wanted[side]),
      `${side}: ${JSON.stringify({ found, wanted })}`,
    ).toBeLessThanOrEqual(NEAR_PX);
  }
}

async function doubleTap(page: Page, at: Point): Promise<void> {
  const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
  await realDoubleTap(page, { x: at.x / scale, y: at.y / scale });
}

async function pastDoubleTap(page: Page): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise((past) => {
        setTimeout(past, ms);
      }),
    PAST_DOUBLE_TAP_MS,
  );
}

async function fingerAt(page: Page, at: Point) {
  return devToolsFinger(page, at, {
    steps: STEPS,
    afterEachMove: () => framesPassed(page),
  });
}

/** Pushes the page to the side it shows last, so that a finger has nothing left to pull in. */
async function panToRightEdge(page: Page): Promise<Drawn> {
  await page.locator("[data-shown-page]").evaluate((scroller) => {
    scroller.scrollTo({ left: scroller.scrollWidth, behavior: "instant" });
  });
  return rested(page);
}

function shownPage(page: Page): Promise<string | null> {
  return page.locator("[data-shown-page]").getAttribute("data-shown-page");
}

test.describe("a pinch under real touches", { tag: "@native" }, () => {
  test.skip(
    ({ browserName, isMobile, platform }) =>
      browserName !== "chromium" || !isMobile || platform !== "android",
    REAL_TOUCHES_ONLY,
  );

  const READINGS = [
    { name: "a page", opening: {}, isOnItsSide: false },
    {
      name: "a page read from right to left",
      opening: { direction: "rightToLeft" },
      isOnItsSide: false,
    },
    {
      name: "a page on a phone on its side",
      opening: { look: { fit: "width" } },
      isOnItsSide: true,
    },
  ] as const satisfies readonly {
    name: string;
    opening: Opening;
    isOnItsSide: boolean;
  }[];

  for (const { name, opening, isOnItsSide } of READINGS) {
    test(`keeps ${name} under both fingers and leaves it there`, async ({
      page,
    }) => {
      if (isOnItsSide) {
        await page.setViewportSize(ON_ITS_SIDE);
      }
      await openReader(page, opening);
      const at = await pointAt(page, 0.45, 0.5);
      const before = await drawnPage(page);

      const fingers = await twoFingersOn(page, at, CLOSE_GAP);
      await fingers.spreadTo(OPEN_GAP);
      const held = await drawnPage(page);
      await fingers.release();
      const after = await rested(page);

      expect(held.width / before.width).toBeGreaterThan(
        (OPEN_GAP / CLOSE_GAP) * (1 - SLOP_SHARE),
      );
      const wanted = shareUnder(before, at);
      for (const drawn of [held, after]) {
        const found = shareUnder(drawn, at);
        expect(Math.abs(found.x - wanted.x)).toBeLessThan(NEAR_SHARE);
        expect(Math.abs(found.y - wanted.y)).toBeLessThan(NEAR_SHARE);
      }
      expectSamePlace(after, held);
      expect(await shownPage(page)).toBe("1");
    });
  }

  for (const { name, opening, isOnItsSide } of READINGS) {
    test(`lets ${name} go smaller than its fit and eases it back`, async ({
      page,
    }) => {
      if (isOnItsSide) {
        await page.setViewportSize(ON_ITS_SIDE);
      }
      await openReader(page, opening);
      const fitted = await drawnPage(page);

      const fingers = await twoFingersOn(
        page,
        await pointAt(page, 0.5, 0.5),
        OPEN_GAP,
      );
      await fingers.spreadTo(CLOSE_GAP);
      const held = await drawnPage(page);
      const watching = untilStill(page);
      await fingers.release();
      const seen = await watching;

      expect(held.width).toBeLessThan(fitted.width * 0.95);
      expect(held.width).toBeGreaterThan(fitted.width * 0.5);
      const between = seen.filter(
        ({ width }) =>
          width > held.width + NEAR_PX && width < fitted.width - NEAR_PX,
      );
      expect(between.length).toBeGreaterThan(1);
      expectSamePlace(await rested(page), fitted);
      expect(await shownPage(page)).toBe("1");
    });
  }

  test("eases a page let go past its largest back to it", async ({ page }) => {
    await openReader(page);
    const fitted = await drawnPage(page);
    const at = await pointAt(page, 0.5, 0.5);
    await pinch(page, at, 40, 180);
    await rested(page);

    const fingers = await twoFingersOn(page, at, 60);
    await fingers.spreadTo(180);
    const held = await drawnPage(page);
    await fingers.release();
    const after = await rested(page);

    expect(held.width).toBeGreaterThan(fitted.width * LARGEST * 1.02);
    expect(Math.abs(after.width - fitted.width * LARGEST)).toBeLessThan(
      NEAR_PX,
    );
  });

  test("takes the page along when both fingers move", async ({ page }) => {
    await openReader(page, { animationsOff: "" });
    const at = await pointAt(page, 0.5, 0.5);
    const before = await drawnPage(page);
    const session = await page.context().newCDPSession(page);
    const send = async (
      type: "touchStart" | "touchMove",
      gap: number,
      down: number,
    ): Promise<void> => {
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: [-gap, gap].map((away, id) => ({
          id,
          x: at.x,
          y: at.y + down + away,
        })),
      });
      await framesPassed(page);
    };

    await send("touchStart", CLOSE_GAP, 0);
    for (let step = 1; step <= STEPS; step += 1) {
      await send("touchMove", CLOSE_GAP + step * 10, step * 8);
    }

    const share = shareUnder(before, at);
    const found = shareUnder(await drawnPage(page), {
      x: at.x,
      y: at.y + STEPS * 8,
    });
    expect(Math.abs(found.y - share.y)).toBeLessThan(NEAR_SHARE);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  });

  test("pans on under the finger left on the glass, and stays put when both lift nearly at once", async ({
    page,
  }) => {
    await openReader(page);
    const at = await pointAt(page, 0.5, 0.5);
    const session = await page.context().newCDPSession(page);
    const send = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      ...touchPoints: (Point & { readonly id: number })[]
    ): Promise<void> => {
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints,
      });
      await framesPassed(page);
    };
    const upper = (gap: number, across = 0) => ({
      id: 0,
      x: at.x + across,
      y: at.y - gap,
    });
    const lower = (gap: number) => ({ id: 1, x: at.x, y: at.y + gap });
    await send("touchStart", upper(CLOSE_GAP), lower(CLOSE_GAP));
    for (let gap = CLOSE_GAP; gap <= OPEN_GAP; gap += 15) {
      await send("touchMove", upper(gap), lower(gap));
    }
    await send("touchEnd", lower(OPEN_GAP));
    const left = await rested(page);

    await send("touchMove", upper(OPEN_GAP, 4));
    expectSamePlace(await drawnPage(page), left);
    for (let across = 10; across <= 70; across += 10) {
      await send("touchMove", upper(OPEN_GAP, across));
    }

    expect((await drawnPage(page)).left - left.left).toBeCloseTo(60, 0);
    await send("touchEnd");
    expect(await shownPage(page)).toBe("1");
  });

  for (const [name, lifted] of [
    ["first", 0],
    ["second", 1],
  ] as const) {
    test(`stays put when the ${name} of three fingers lifts, and follows the two left`, async ({
      page,
    }) => {
      await openReader(page);
      const at = await pointAt(page, 0.5, 0.45);
      const session = await page.context().newCDPSession(page);
      const down = new Map<number, Point>([
        [0, { x: at.x, y: at.y - CLOSE_GAP }],
        [1, { x: at.x, y: at.y + CLOSE_GAP }],
      ]);
      const send = async (
        type: "touchStart" | "touchMove" | "touchEnd",
        points: ReadonlyMap<number, Point> = down,
      ): Promise<void> => {
        await session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: [...points].map(([id, point]) => ({ id, ...point })),
        });
        await framesPassed(page);
      };
      await send("touchStart");
      for (let gap = CLOSE_GAP; gap <= 2 * CLOSE_GAP; gap += 10) {
        down.set(0, { x: at.x, y: at.y - gap });
        down.set(1, { x: at.x, y: at.y + gap });
        await send("touchMove");
      }
      const palm = { x: at.x + 60, y: at.y + 3 * CLOSE_GAP };
      down.set(2, palm);
      await send("touchStart");
      const held = await drawnPage(page);

      const gone = down.get(lifted) ?? at;
      down.delete(lifted);
      await send("touchEnd", new Map([[lifted, gone]]));
      down.set(2, { x: palm.x + 1, y: palm.y });
      await send("touchMove");
      expectSamePlace(await rested(page), held);

      const [left = at] = down.values();
      const gapNow = Math.hypot(palm.x - left.x, palm.y - left.y);
      for (let step = 1; step <= STEPS; step += 1) {
        const share = (0.5 * step) / STEPS;
        down.set(2, {
          x: palm.x + (palm.x - left.x) * share,
          y: palm.y + (palm.y - left.y) * share,
        });
        await send("touchMove");
      }
      const grown = (await drawnPage(page)).width / held.width;
      expect(grown).toBeLessThanOrEqual(1.5);
      expect(grown).toBeGreaterThan(1.5 * (1 - 30 / gapNow));
      await send("touchEnd", new Map());
    });
  }

  test("closes a page a double tap made larger", async ({ page }) => {
    await openReader(page);
    const fitted = await drawnPage(page);
    const at = await pointAt(page, 0.5, 0.5);
    await doubleTap(page, at);
    expect((await rested(page)).width).toBeCloseTo(2 * fitted.width, 0);
    await pastDoubleTap(page);

    await pinch(page, at, OPEN_GAP, 100);
    const part = await rested(page);
    await pinch(page, at, OPEN_GAP, CLOSE_GAP);

    expect(part.width).toBeGreaterThan(fitted.width * 1.2);
    expect(part.width).toBeLessThan(fitted.width * 1.7);
    expectSamePlace(await rested(page), fitted);
  });

  for (const [place, across] of [
    ["middle", 0.5],
    ["side", 0.92],
  ] as const) {
    test(`eases a pinched page back to its fit on a double tap at the ${place}`, async ({
      page,
    }) => {
      await openReader(page);
      const fitted = await drawnPage(page);
      await pinch(page, await pointAt(page, 0.5, 0.5), CLOSE_GAP, OPEN_GAP);
      const large = await rested(page);
      await pastDoubleTap(page);

      const watching = untilStill(page);
      await doubleTap(page, await pointAt(page, across, 0.5));
      await watching;
      const seen = await untilStill(page);

      expect(large.width).toBeGreaterThan(fitted.width * 1.5);
      expectSamePlace(seen.at(-1) ?? large, fitted);
      expect(await shownPage(page)).toBe("1");
    });
  }

  test("turns no page on a tap at the side of a pinched page, and turns them again at its fit", async ({
    page,
  }) => {
    await openReader(page);
    const side = await pointAt(page, 0.95, 0.5);
    await pinch(page, await pointAt(page, 0.5, 0.5), CLOSE_GAP, OPEN_GAP);
    await rested(page);

    await page.touchscreen.tap(side.x, side.y);
    await pastDoubleTap(page);
    expect(await shownPage(page)).toBe("1");
    await doubleTap(page, side);
    await rested(page);
    await pastDoubleTap(page);
    await page.touchscreen.tap(side.x, side.y);

    await expect.poll(() => shownPage(page)).toBe("2");
  });

  for (const [axis, from, by] of [
    ["side", { x: 0.7, y: 0.5 }, { x: -160, y: 0 }],
    ["top", { x: 0.5, y: 0.3 }, { x: 0, y: 160 }],
  ] as const) {
    test(`lets a zoomed page be pulled past its ${axis} and eases it back`, async ({
      page,
    }) => {
      await openReader(page);
      await doubleTap(page, await pointAt(page, 0.5, 0.5));
      await rested(page);
      await pastDoubleTap(page);
      await panToRightEdge(page);
      if (axis === "top") {
        await page.locator("[data-shown-page]").evaluate((scroller) => {
          scroller.scrollTo({ top: 0, behavior: "instant" });
        });
      }
      const before = await rested(page);

      const finger = await fingerAt(page, await pointAt(page, from.x, from.y));
      await finger.to(by.x, by.y);
      const held = await drawnPage(page);
      const watching = untilStill(page);
      await finger.release();
      const seen = await watching;

      const pulled =
        axis === "side" ? before.left - held.left : held.top - before.top;
      expect(pulled).toBeGreaterThan(20);
      expect(pulled).toBeLessThan(120);
      const between = seen.filter(({ left, top }) => {
        const still = axis === "side" ? before.left - left : top - before.top;
        return still > NEAR_PX && still < pulled - NEAR_PX;
      });
      expect(between.length).toBeGreaterThan(1);
      expectSamePlace(await rested(page), before);
      expect(await shownPage(page)).toBe("1");
    });
  }

  test("catches a page still easing back under the next finger", async ({
    page,
    browserName,
  }) => {
    await openReader(page);
    await doubleTap(page, await pointAt(page, 0.5, 0.5));
    await rested(page);
    await pastDoubleTap(page);
    const before = await panToRightEdge(page);
    const from = await pointAt(page, 0.7, 0.5);
    const hand = await handOn(page, browserName);
    await hand.down(FIRST_FINGER, from);
    for (let step = 1; step <= STEPS; step += 1) {
      await hand.move(FIRST_FINGER, {
        x: from.x - (160 * step) / STEPS,
        y: from.y,
      });
      await framesPassed(page);
    }
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Animation.enable");
    await devtools.send("Animation.setPlaybackRate", { playbackRate: 0.05 });
    await hand.up(FIRST_FINGER);
    await framesPassed(page);

    await hand.down(SECOND_FINGER, from);
    await framesPassed(page);
    const caught = await drawnPage(page);
    await framesPassed(page);

    expectSamePlace(await drawnPage(page), caught);
    expect(before.left - caught.left).toBeGreaterThan(NEAR_PX);
    await hand.up(SECOND_FINGER);
  });

  for (const [name, isReduced] of [
    ["the phone removes animations", true],
    ["the reader's animations are off", false],
  ] as const) {
    test(`stops at the limits and at the edges when ${name}`, async ({
      page,
    }) => {
      await openReader(page, { animationsOff: isReduced ? "" : "reader" });
      if (isReduced) {
        await systemMotions?.send(true);
        await framesPassed(page);
      }
      const fitted = await drawnPage(page);
      const at = await pointAt(page, 0.5, 0.5);

      const fingers = await twoFingersOn(page, at, OPEN_GAP);
      await fingers.spreadTo(CLOSE_GAP);
      expectSamePlace(await drawnPage(page), fitted);
      await fingers.release();
      await pinch(page, at, CLOSE_GAP, OPEN_GAP);
      const large = await drawnPage(page);
      expect(large.width).toBeGreaterThan(fitted.width * 1.5);
      const edge = await panToRightEdge(page);
      const finger = await fingerAt(page, await pointAt(page, 0.7, 0.5));
      await finger.to(-160);

      expectSamePlace(await drawnPage(page), edge);
      await finger.release();
      await pastDoubleTap(page);
      await doubleTap(page, at);
      await framesPassed(page);
      expectSamePlace(await drawnPage(page), fitted);
    });
  }
});

test.describe("a pinch on the long strip", { tag: "@native" }, () => {
  test.skip(
    ({ browserName, isMobile, platform }) =>
      browserName !== "chromium" || !isMobile || platform !== "android",
    REAL_TOUCHES_ONLY,
  );
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => tallStripBook(),
    } satisfies FakeBackend,
  });

  test("lets the long strip go smaller than the screen and eases it back", async ({
    page,
  }) => {
    await openReader(page, { isStrip: true });
    const fitted = await drawnPage(page);

    const fingers = await twoFingersOn(
      page,
      await pointAt(page, 0.5, 0.5),
      OPEN_GAP,
    );
    await fingers.spreadTo(CLOSE_GAP);
    const held = await drawnPage(page);
    const watching = untilStill(page);
    await fingers.release();
    const seen = await watching;

    expect(held.width).toBeLessThan(fitted.width * 0.95);
    const between = seen.filter(
      ({ width }) =>
        width > held.width + NEAR_PX && width < fitted.width - NEAR_PX,
    );
    expect(between.length).toBeGreaterThan(1);
    expect((await rested(page)).width).toBeCloseTo(fitted.width, 0);
  });

  test("lets a pinched strip be pulled past its side and eases it back", async ({
    page,
  }) => {
    await openReader(page, { isStrip: true });
    await pinch(page, await pointAt(page, 0.5, 0.5), CLOSE_GAP, OPEN_GAP);
    await rested(page);
    const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
    expect(scale).toBeGreaterThan(1.5);
    const at = await pointAt(page, 0.5, 0.5);
    const from = { x: at.x / scale, y: at.y / scale };
    for (let pull = 0; pull < 3; pull += 1) {
      const finger = await fingerAt(page, from);
      await finger.to(-150 / scale);
      await finger.release();
      await rested(page);
    }
    const before = await drawnPage(page);

    const finger = await fingerAt(page, from);
    await finger.to(-150 / scale);
    const held = await drawnPage(page);
    await finger.release();

    expect(before.left - held.left).toBeGreaterThan(20);
    expect((await rested(page)).left).toBeCloseTo(before.left, 0);
  });
});

test.describe(
  "a pinch while a page is guided or cropped",
  { tag: "@native" },
  () => {
    test.skip(
      ({ browserName, isMobile, platform }) =>
        browserName !== "chromium" || !isMobile || platform !== "android",
      REAL_TOUCHES_ONLY,
    );

    let croppedPagesCome: () => void = () => undefined;
    let panelsCome: (() => void) | undefined;
    let holdsPanelsBack = false;

    test.beforeEach(() => {
      holdsPanelsBack = false;
      panelsCome = undefined;
    });

    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: () => readerBook(NOT_STARTED),
        pagePanels: async () => {
          const size = { width: PAGE_WIDTH, height: PAGE_HEIGHT };
          if (!holdsPanelsBack) {
            return { kind: "wholePage", size };
          }
          await new Promise<void>((come) => {
            panelsCome = come;
          });
          return {
            kind: "panels",
            size,
            panels: [
              { x: 0, y: 0, width: 1800, height: 900 },
              { x: 0, y: 1000, width: 1800, height: 1500 },
            ],
          };
        },
        croppedPagePaths: async (...asked) => {
          await new Promise<void>((come) => {
            croppedPagesCome = come;
          });
          return DEFAULT_BACKEND.croppedPagePaths(...asked);
        },
      } satisfies FakeBackend,
    });

    function moreSheet(page: Page): Locator {
      return page.getByRole("dialog", { name: BOOK_TITLE });
    }

    async function chooseGuidedPanels(page: Page): Promise<void> {
      await page.keyboard.press("m");
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      await settle(moreSheet(page));
      await page.getByText("Guided panels", { exact: true }).click();
      await expect(
        page.getByRole("group", { name: "Guided panels" }),
      ).toBeVisible();
    }

    function browserScale(page: Page): Promise<number | undefined> {
      return page.evaluate(() => window.visualViewport?.scale);
    }

    test("leaves the screen alone when the fingers land on a sheet still closing over the page", async ({
      page,
    }) => {
      await openReader(page);
      const session = await page.context().newCDPSession(page);
      await session.send("Animation.enable");
      const at = await pointAt(page, 0.5, 0.3);
      await page.keyboard.press("m");
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      await settle(moreSheet(page));
      await session.send("Animation.setPlaybackRate", {
        playbackRate: SLOWED,
      });
      await page.getByText("Guided panels", { exact: true }).click();
      await expect(moreSheet(page)).toHaveAttribute("data-state", "closed");

      await pinch(page, at, CLOSE_GAP, OPEN_GAP);

      await expect(moreSheet(page)).toHaveAttribute("data-state", "closed");
      expect(await browserScale(page)).toBe(1);

      await session.send("Animation.setPlaybackRate", { playbackRate: 1 });
      await expect(moreSheet(page)).toHaveCount(0);
      const fitted = await rested(page);
      await pinch(page, at, CLOSE_GAP, OPEN_GAP);

      expect((await rested(page)).width).toBeGreaterThan(fitted.width * 1.5);
      expect(await browserScale(page)).toBe(1);
    });

    for (const { when, spreadBefore } of [
      { when: "land", spreadBefore: CLOSE_GAP },
      { when: "spread", spreadBefore: 100 },
    ]) {
      test(`keeps following two fingers when the page's panels arrive as they ${when}`, async ({
        page,
      }) => {
        holdsPanelsBack = true;
        await openReader(page);
        await chooseGuidedPanels(page);
        await expect(moreSheet(page)).toHaveCount(0);
        await hideControls(page);
        await expect.poll(() => panelsCome !== undefined).toBe(true);
        const fitted = await rested(page);

        const fingers = await twoFingersOn(
          page,
          await pointAt(page, 0.5, 0.5),
          CLOSE_GAP,
        );
        await fingers.spreadTo(spreadBefore);
        panelsCome?.();
        await rested(page);
        await fingers.spreadTo(OPEN_GAP);
        const held = await drawnPage(page);
        await fingers.release();
        const after = await rested(page);

        expect(held.width).toBeGreaterThan(
          fitted.width * (OPEN_GAP / CLOSE_GAP) * (1 - SLOP_SHARE),
        );
        expectSamePlace(after, held);
        expect(await browserScale(page)).toBe(1);

        await pastDoubleTap(page);
        await doubleTap(page, await pointAt(page, 0.5, 0.5));
        holdsPanelsBack = false;
        await expect(page.locator("[data-reader-zoom]")).toHaveCount(0);
      });
    }

    test("keeps a panel framed while the browser draws it larger, and fits it on a double tap", async ({
      page,
    }) => {
      holdsPanelsBack = true;
      await openReader(page);
      await chooseGuidedPanels(page);
      await expect(moreSheet(page)).toHaveCount(0);
      await hideControls(page);
      await expect.poll(() => panelsCome !== undefined).toBe(true);
      panelsCome?.();
      await expect(page.getByText("Panel 1 of 2").first()).toBeVisible();
      const framed = await rested(page);

      await pinch(page, await pointAt(page, 0.5, 0.5), CLOSE_GAP, OPEN_GAP);
      const scale = (await browserScale(page)) ?? 1;
      const larger = await rested(page);

      expect(scale).toBeGreaterThan(1.5);
      expect(larger.width / framed.width).toBeCloseTo(scale, 1);

      await pastDoubleTap(page);
      await doubleTap(page, await pointAt(page, 0.5, 0.5));
      await expect.poll(() => browserScale(page)).toBe(1);
      expectSamePlace(await rested(page), framed);
    });

    for (const { name, layout, number } of [
      { name: "without panels", layout: "one", number: 1 },
      { name: "beside another", layout: "two", number: 2 },
    ]) {
      test(`makes a page ${name} larger in Guided panels, drawn by the reader itself`, async ({
        page,
      }) => {
        await openReader(page, { look: { layout } });
        if (number > 1) {
          await page.keyboard.press("ArrowRight");
          await expect.poll(() => shownPage(page)).toBe(String(number));
        }
        await chooseGuidedPanels(page);
        await expect(moreSheet(page)).toHaveCount(0);
        await hideControls(page);
        const fitted = await drawnPage(page, number);

        await pinch(page, await pointAt(page, 0.5, 0.5), CLOSE_GAP, OPEN_GAP);
        await rested(page);

        expect((await drawnPage(page, number)).width).toBeGreaterThan(
          fitted.width * (OPEN_GAP / CLOSE_GAP) * (1 - SLOP_SHARE),
        );
        expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
      });
    }

    test("brings in the cropped pages only once the fingers have lifted, at the zoom they left", async ({
      page,
    }) => {
      await openReader(page);
      const picture = page.locator('[data-shown-page] img[alt="Page 1"]');
      await page.keyboard.press("m");
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      const crop = page.getByRole("switch", { name: "Crop white borders" });
      await crop.press("Space");
      await expect(crop).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(crop).toBeHidden();
      await hideControls(page);
      const at = await pointAt(page, 0.5, 0.5);
      const pill = page.locator("[data-reader-zoom]");

      const fingers = await twoFingersOn(page, at, CLOSE_GAP);
      await fingers.spreadTo(100);
      const label = await pill.textContent();
      croppedPagesCome();
      await expect(
        page.locator('main img[src$="/cropped"]').first(),
      ).toBeAttached();
      await rested(page);
      await expect(picture.first()).not.toHaveAttribute("src", /cropped/u);
      await fingers.release();

      await expect(
        page.locator('[data-shown-page] img[alt="Page 1"]:not([aria-hidden])'),
      ).toHaveAttribute("src", /cropped$/u);
      await expect(pill).toHaveText(label ?? "");
      await rested(page);
      await pastDoubleTap(page);
      await doubleTap(page, at);
      await expect(pill).toHaveCount(0);
    });
  },
);
