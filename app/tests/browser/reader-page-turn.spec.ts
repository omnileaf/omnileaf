import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  framesPassed,
  pixelAt,
  pixelOf,
  screenshotPixels,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  LOADING_A_PAGE,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pageDrawnAtRest,
  pageIndexOf,
  pauseTheClock,
  pinchTo,
  pressControl,
  PREVIOUS_BOOK,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { CommandFailure, fakeProtocolRoute } from "./fake-backend.ts";
import {
  decodedAt,
  decodeLate,
  hasSlid,
  isHeldDecoded,
  letDecodesRunLate,
  moveSourcesMidDecode,
  contrastUnder,
  recordBarePages,
  recordFirstSlide,
  recordSpinners,
  refuseDecodes,
  stopRecordingBarePages,
  stopRecordingSpinners,
} from "./reader-paint.ts";
import { devToolsFinger, type Finger } from "./touch-finger.ts";

const PAGE_TURN_HELP =
  "Animated turns follow your finger. With reduced motion a drag still follows it, then settles at once.";
const LINUX_PAGE_TURN_HELP = "Animated turns follow your finger.";
const LOOK_KEY = "omnileaf.readerSettings.all";
const GUIDES_SEEN = [
  "omnileaf.readerGuide.leftToRight",
  "omnileaf.readerGuide.rightToLeft",
];
const ANIMATIONS_STILL_KEY = "omnileaf.animationsStill";
const DRAG_PX = 100;
const SHORT_DRAG_PX = 30;
const CLOSE_PX = 4;
const TURN_SHARES = [0, 0.25, 0.5, 0.75, 1] as const;
const MID_TURN = [0.5] as const;
const AT_REST = [0] as const;
const COVER_SAMPLES = 20;
const SLOW_SLIDE_MS = 100_000;
const SLIDE_MS = 350;
const QUICK_TURN_MS = 50;
const SMALL_MOVE_PX = 6;
const NEVER_ARRIVING_PAGE = 16;
const CAUGHT_AT = 0.4;
const TAPPED_ACROSS = 0.75;
const TAPPED_AT_THE_EDGE = 0.95;
const PHONE_SCREEN = { width: 390, height: 844 };
const SCROLLBAR_ROOM_PX = 20;
const SCROLLBAR_ROOM_TAKEN =
  "[data-shown-page] { border-inline-end: 16px solid transparent; }";
const TAPPED_DOWN = 0.4;
const OPENING = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;
const DECODE_WITHIN_THE_WAIT_MS = 150;
const DECODE_PAST_THE_WAIT_MS = 1500;
const QUICK_DECODE_MS = 50;
const HOLD_MS = 300;
const RIGHT = 1;
const LEFT = -1;

type Side = typeof RIGHT | typeof LEFT;

test.use({ backend: readerBackend(DEFAULT_BACKEND, OPENING) });

interface Opening {
  readonly stored?: Record<string, string>;
  readonly pageArrives?: (index: number) => Promise<void>;
  readonly pageFails?: (index: number) => boolean;
}

/** Opens the book for a reader who chose Instant, unless `look` names another page turn. */
async function openBookWith(
  page: Page,
  look: object,
  { stored = {}, pageArrives, pageFails }: Opening = {},
): Promise<void> {
  await page.addInitScript(
    ({ key, value, guides, entries }) => {
      localStorage.setItem(key, value);
      for (const guide of guides) {
        localStorage.setItem(guide, "seen");
      }
      for (const [entry, setting] of Object.entries(entries)) {
        localStorage.setItem(entry, setting);
      }
    },
    {
      key: LOOK_KEY,
      value: JSON.stringify({ ...INSTANT_TURNS, ...look }),
      guides: GUIDES_SEEN,
      entries: stored,
    },
  );
  await servePages(
    page,
    pageArrives === undefined ? undefined : (_, index) => pageArrives(index),
  );
  if (pageFails !== undefined) {
    await page.route(fakeProtocolRoute("omni"), async (route) => {
      const index = pageIndexOf(route.request().url());
      await (index !== undefined && pageFails(index)
        ? route.abort()
        : route.fallback());
    });
  }
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
  await expect(shownPage(page, 14)).toBeVisible();
}

async function openBookOnAPausedClock(
  ...opening: Parameters<typeof openBookWith>
): Promise<void> {
  const [page] = opening;
  await page.clock.install();
  await openBookWith(...opening);
  await pauseTheClock(page);
}

function shownPage(page: Page, number: number): Locator {
  return page
    .getByRole("main")
    .getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

function anyPage(page: Page, number: number): Locator {
  return page.getByRole("main").locator(`img[alt="Page ${String(number)}"]`);
}

async function expectDecoded(page: Page, number: number): Promise<void> {
  await expect(anyPage(page, number)).not.toHaveClass(/invisible/);
}

async function pageAreaWidth(page: Page): Promise<number> {
  const box = await page.locator("[data-shown-page]").boundingBox();
  if (box === null) {
    throw new Error("the page area is not on screen");
  }
  return box.width;
}

interface PagePlace {
  readonly x: number;
  readonly isVisible: boolean;
}

interface TurnFrames {
  readonly moving: number;
  readonly frames: readonly (readonly PagePlace[])[];
}

function framesOfTheTurn(
  page: Page,
  numbers: readonly number[],
): Promise<TurnFrames> {
  return page.evaluate(
    ({ pages, shares }) => {
      const moving = document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect instanceof KeyframeEffect &&
            animation.effect
              .getKeyframes()
              .some((frame) => "translate" in frame),
        );
      for (const animation of moving) {
        animation.pause();
      }
      const placeOf = (number: number): PagePlace => {
        const image = document.querySelector(
          `main img[alt="Page ${String(number)}"]`,
        );
        return image === null
          ? { x: Number.NaN, isVisible: false }
          : {
              x: image.getBoundingClientRect().x,
              isVisible: getComputedStyle(image).visibility === "visible",
            };
      };
      const frames = shares.map((share) => {
        for (const animation of moving) {
          const duration = Number(animation.effect?.getTiming().duration ?? 0);
          animation.currentTime = share * duration;
        }
        return pages.map(placeOf);
      });
      for (const animation of moving) {
        animation.finish();
      }
      return { moving: moving.length, frames };
    },
    { pages: numbers, shares: TURN_SHARES },
  );
}

interface CellsSeen {
  readonly gaps: number;
  readonly offScreen: number;
}

function cellsOfTheTurn(
  page: Page,
  shares: readonly number[] = TURN_SHARES,
): Promise<CellsSeen[]> {
  return page.evaluate(
    ({ moments, samples }) => {
      const moving = document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect instanceof KeyframeEffect &&
            animation.effect
              .getKeyframes()
              .some((frame) => "translate" in frame),
        );
      for (const animation of moving) {
        animation.pause();
      }
      const area = document
        .querySelector("[data-shown-page]")
        ?.getBoundingClientRect();
      if (area === undefined) {
        throw new Error("the page area is not on screen");
      }
      const cells = (): Element[] => [
        ...new Set(
          [...document.querySelectorAll('main img[alt^="Page "]')].flatMap(
            (image) => image.parentElement?.parentElement ?? [],
          ),
        ),
      ];
      const isOnScreen = (box: DOMRect): boolean =>
        box.right > area.left &&
        box.left < area.right &&
        box.bottom > area.top &&
        box.top < area.bottom;
      const seen = moments.map((share) => {
        for (const animation of moving) {
          const duration = Number(animation.effect?.getTiming().duration ?? 0);
          animation.currentTime = share * duration;
        }
        const painted = cells().filter((cell) =>
          cell.checkVisibility({ visibilityProperty: true }),
        );
        const xs = Array.from(
          { length: samples },
          (_, step) => area.left + ((step + 0.5) * area.width) / samples,
        );
        const gaps = xs.filter(
          (x) =>
            !painted.some((cell) => {
              const box = cell.getBoundingClientRect();
              return box.left <= x && x <= box.right;
            }),
        ).length;
        const offScreen = cells().filter(
          (cell) =>
            (cell.checkVisibility({ visibilityProperty: true }) ||
              cell.getAnimations().length > 0) &&
            !isOnScreen(cell.getBoundingClientRect()),
        ).length;
        return { gaps, offScreen };
      });
      for (const animation of moving) {
        animation.finish();
      }
      return seen;
    },
    { moments: shares, samples: COVER_SAMPLES },
  );
}

/** Waits for the slide first, as the reader starts it once the page coming in is decoded again. */
async function holdSlidesAt(page: Page, share: number): Promise<void> {
  await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
  await page.evaluate((held) => {
    const timed = document
      .getAnimations()
      .filter(({ timeline }) => timeline === document.timeline);
    for (const animation of timed) {
      animation.pause();
      const duration = Number(animation.effect?.getTiming().duration ?? 0);
      animation.currentTime = held * duration;
    }
  }, share);
}

async function slowSlides(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `:root, :root * { --native-duration-slide: ${String(SLOW_SLIDE_MS)}ms !important; --native-duration-fast-spatial: ${String(SLOW_SLIDE_MS)}ms !important; }`,
  });
}

async function countSlidesOf(
  page: Page,
  selector: string,
): Promise<() => Promise<number>> {
  const slides = await page.evaluateHandle((wanted) => {
    const counted = { count: 0 };
    const { animate } = Element.prototype as {
      animate: (
        this: Element,
        ...motion: Parameters<Element["animate"]>
      ) => Animation;
    };
    Element.prototype.animate = function counting(...motion) {
      counted.count += this.querySelector(wanted) === null ? 0 : 1;
      return animate.apply(this, motion);
    };
    return counted;
  }, selector);
  return () => slides.evaluate(({ count }) => count);
}

function slidesUnderWay(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect instanceof KeyframeEffect &&
            animation.effect
              .getKeyframes()
              .some((frame) => "translate" in frame),
        ).length,
  );
}

/** Waits for the slides to start first, as a slide moved on before its first frame has no start the next reader could go on from. */
async function moveSlidesOnTo(page: Page, share: number): Promise<void> {
  await page.evaluate(async (wanted) => {
    const slides = document.getAnimations();
    await Promise.allSettled(slides.map(({ ready }) => ready));
    for (const animation of slides) {
      const duration = Number(animation.effect?.getTiming().duration);
      if (Number.isFinite(duration)) {
        animation.currentTime = wanted * duration;
      }
    }
  }, share);
}

function leastSlideShare(page: Page): Promise<number> {
  return page.evaluate(() =>
    Math.min(
      ...document
        .getAnimations()
        .filter(
          ({ effect }) =>
            effect instanceof KeyframeEffect &&
            effect.getKeyframes().some((frame) => "translate" in frame),
        )
        .map(
          ({ currentTime, effect }) =>
            Number(currentTime) / Number(effect?.getTiming().duration),
        ),
    ),
  );
}

function slideStarts(page: Page): Promise<unknown[]> {
  return page.evaluate(() => [
    ...new Set(
      document
        .getAnimations()
        .filter(
          ({ effect }) =>
            effect instanceof KeyframeEffect &&
            effect.getKeyframes().some((frame) => "translate" in frame),
        )
        .map(({ startTime }) => startTime),
    ),
  ]);
}

async function expectSlidesStartTogether(page: Page): Promise<void> {
  await expect.poll(() => slideStarts(page)).toEqual([expect.any(Number)]);
}

/** WebKit counts a slide from its last frame, so on a slow machine a slide at the reader's own speed can end before the test sees it. */
async function turnSlowly(
  page: Page,
  turn: () => Promise<void>,
): Promise<void> {
  await slowSlides(page);
  await turn();
  await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
}

async function framesOfASlowTurn(
  page: Page,
  turn: () => Promise<void>,
  numbers: readonly number[],
): Promise<TurnFrames> {
  await turnSlowly(page, turn);
  return framesOfTheTurn(page, numbers);
}

async function finishSlides(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getComputedTiming().endTime !== Infinity) {
        animation.finish();
      }
    }
  });
}

/** Waits for a whole turn, as its slide starts only once the page coming in is decoded or couldn't be shown, and a headless WebKit just started can go over 3 seconds before it draws its first frame. */
async function expectTurnOver(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator('[data-turns="0"]')
        .evaluateAll((shown) =>
          shown.map((cell) => (cell as HTMLElement).style.translate),
        ),
    )
    .toEqual([""]);
}

function expectBeside(
  [shown, other]: readonly PagePlace[],
  side: Side,
  width: number,
): void {
  expect(shown?.isVisible).toBe(true);
  expect(other?.isVisible).toBe(true);
  expect(
    Math.abs(
      (other?.x ?? Number.NaN) - (shown?.x ?? Number.NaN) - side * width,
    ),
  ).toBeLessThan(CLOSE_PX);
}

function expectNear(actual: number | undefined, expected: number): void {
  expect(Math.abs((actual ?? Number.NaN) - expected)).toBeLessThan(CLOSE_PX);
}

async function leftOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("the page is not on screen");
  }
  return box.x;
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

async function dragBy(page: Page, across: number): Promise<void> {
  const box = await page.locator("[data-tap-zones]").boundingBox();
  if (box === null) {
    throw new Error("the tap zones are not on screen");
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + across, y, { steps: 5 });
}

async function dragUnderneath(page: Page, across: number): Promise<void> {
  const surface = page.locator("[data-tap-zones]");
  const box = await surface.boundingBox();
  if (box === null) {
    throw new Error("the tap zones are not on screen");
  }
  const pointer = {
    pointerType: "touch",
    isPrimary: true,
    clientY: box.y + box.height / 2,
  };
  const x = box.x + box.width / 2;
  await surface.dispatchEvent("pointerdown", { ...pointer, clientX: x });
  await surface.dispatchEvent("pointermove", {
    ...pointer,
    clientX: x + across,
  });
  await surface.dispatchEvent("pointerup", { ...pointer, clientX: x + across });
}

function upNext(page: Page): Locator {
  return page.getByRole("heading", {
    level: 2,
    name: `${BOOK_TITLE} finished`,
  });
}

test("moves the page with the finger while it slides, then turns it", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  const start = await leftOf(shownPage(page, 14));

  await dragBy(page, -DRAG_PX);

  expect(
    Math.abs((await leftOf(shownPage(page, 14))) - (start - DRAG_PX)),
  ).toBeLessThan(CLOSE_PX);
  await page.mouse.up();
  await expectOnPage(page, 15);
  await expect
    .poll(async () => Math.abs((await leftOf(shownPage(page, 15))) - start))
    .toBeLessThan(CLOSE_PX);
});

test("puts the page back when a slide stops short of turning it", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  const start = await leftOf(shownPage(page, 14));

  await dragBy(page, -SHORT_DRAG_PX);
  await page.mouse.up();

  await expect
    .poll(async () => Math.abs((await leftOf(shownPage(page, 14))) - start))
    .toBeLessThan(CLOSE_PX);
  await expectOnPage(page, 14);
});

test("keeps the page still under the finger when pages turn at once", async ({
  page,
}) => {
  await openBookWith(page, {});
  const start = await leftOf(shownPage(page, 14));

  await dragBy(page, -DRAG_PX);

  expect(await leftOf(shownPage(page, 14))).toBe(start);
  await page.mouse.up();
  await expectOnPage(page, 15);
});

test("settles a slide at once with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBookWith(page, { pageTurn: "slide" });
  const start = await leftOf(shownPage(page, 14));

  await dragBy(page, -SHORT_DRAG_PX);
  expect(await leftOf(shownPage(page, 14))).toBeLessThan(start - CLOSE_PX);
  await page.mouse.up();

  expect(Math.abs((await leftOf(shownPage(page, 14))) - start)).toBeLessThan(
    CLOSE_PX,
  );
});

async function expectSwipeToGoOnAtOnce(
  page: Page,
  { to, drag }: { readonly to: number; readonly drag: number },
): Promise<void> {
  await openBookOnAPausedClock(
    page,
    { pageTurn: "slide" },
    {
      pageArrives: (index) =>
        index + 1 === to ? new Promise(() => undefined) : Promise.resolve(),
    },
  );
  await slowSlides(page);
  const start = await leftOf(shownPage(page, 14));
  await dragBy(page, drag);
  expectNear(await leftOf(shownPage(page, 14)), start + drag);

  await page.mouse.up();

  await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
  const goneOn = (await leftOf(anyPage(page, 14))) - start - drag;
  expect(goneOn * Math.sign(drag)).toBeGreaterThanOrEqual(0);
  await finishSlides(page);
  await expectOnPage(page, to);
  await page.clock.runFor(SPINNER_DELAY_MS);
  await expect(loadingSaid(page)).toHaveText([`Loading page ${String(to)}`]);
}

test(
  "keeps a page on screen after quick swipes past pages that are all still on their way",
  { tag: "@native" },
  async ({ page }) => {
    const swipes = 3;
    await openBookOnAPausedClock(
      page,
      { pageTurn: "slide" },
      {
        pageArrives: (index) =>
          index >= 14 && index < 14 + swipes
            ? new Promise(() => undefined)
            : Promise.resolve(),
      },
    );
    await slowSlides(page);

    for (let swiped = 0; swiped < swipes; swiped += 1) {
      await dragBy(page, -DRAG_PX);
      await page.mouse.up();
    }

    await page.clock.runFor(LONGEST_DECODE_WAIT_MS - 1);
    await expect(anyPage(page, 14)).toBeInViewport();
    await expect(anyPage(page, 14)).toBeVisible();
    await page.clock.runFor(1);
    await expect(anyPage(page, 14)).not.toBeInViewport();
    await expectOnPage(page, 14 + swipes);
  },
);

const DRAGS = [
  { turn: "next", to: 15, drag: -DRAG_PX, side: RIGHT },
  { turn: "previous", to: 13, drag: DRAG_PX, side: LEFT },
] as const;

for (const { turn, to, drag, side } of DRAGS) {
  test(`draws the ${turn} page beside the page shown while a drag turns to it, both moving with the finger`, async ({
    page,
  }) => {
    await openBookWith(page, { pageTurn: "slide" });
    await expectDecoded(page, to);
    const start = await leftOf(shownPage(page, 14));
    const width = await pageAreaWidth(page);

    await dragBy(page, drag);

    await expect(anyPage(page, to)).toBeVisible();
    expectNear(await leftOf(shownPage(page, 14)), start + drag);
    expectNear(await leftOf(anyPage(page, to)), start + drag + side * width);
  });

  test(`goes on at once from where a swipe let go of the page, though the ${turn} page is still on its way`, async ({
    page,
  }) => {
    await expectSwipeToGoOnAtOnce(page, { to, drag });
  });
}

test.describe("a book read right to left", () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND, OPENING),
      openBook: () => ({
        ...readerBook(OPENING),
        readingDirection: "rightToLeft",
      }),
    },
  });

  const RIGHT_TO_LEFT_DRAGS = [
    { turn: "next", to: 15, drag: DRAG_PX, side: LEFT },
    { turn: "previous", to: 13, drag: -DRAG_PX, side: RIGHT },
  ] as const;

  for (const { turn, to, drag, side } of RIGHT_TO_LEFT_DRAGS) {
    test(`draws the ${turn} page on its own side while a drag turns to it`, async ({
      page,
    }) => {
      await openBookWith(page, { pageTurn: "slide" });
      await expectDecoded(page, to);
      const start = await leftOf(shownPage(page, 14));
      const width = await pageAreaWidth(page);

      await dragBy(page, drag);

      await expect(anyPage(page, to)).toBeVisible();
      expectNear(await leftOf(anyPage(page, to)), start + drag + side * width);
    });

    test(`goes on at once from where a swipe let go of the page, though the ${turn} page is still on its way`, async ({
      page,
    }) => {
      await expectSwipeToGoOnAtOnce(page, { to, drag });
    });
  }

  test.describe("on a phone's screen", () => {
    test.use({ viewport: PHONE_SCREEN });

    test("keeps the double-tapped point under the pointer as the page zooms in", async ({
      page,
    }) => {
      await expectZoomKeepsTheTappedPoint(page);
    });
  });

  test("slides the last page back in from the right on turning back from Up next", async ({
    page,
  }) => {
    await openBookWith(page, { pageTurn: "slide" });
    await page.keyboard.press("End");
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
    const start = await leftOf(shownPage(page, PAGE_COUNT));
    const width = await pageAreaWidth(page);
    await page.keyboard.press("ArrowLeft");
    await expect(upNext(page)).toBeVisible();
    await finishSlides(page);

    const { moving, frames } = await framesOfASlowTurn(
      page,
      () => page.keyboard.press("ArrowRight"),
      [PAGE_COUNT],
    );

    expect(moving).toBeGreaterThan(0);
    expectNear(frames[0]?.[0]?.x, start + width);
    expectNear(frames.at(-1)?.[0]?.x, start);
  });
});

test("carries both pages on together after a drag past the turn, with no frame left without a page", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  const start = await leftOf(shownPage(page, 14));
  const width = await pageAreaWidth(page);
  await dragBy(page, -DRAG_PX);

  const { moving, frames } = await framesOfASlowTurn(
    page,
    () => page.mouse.up(),
    [14, 15],
  );

  expect(moving).toBeGreaterThan(0);
  expectNear(frames[0]?.[0]?.x, start - DRAG_PX);
  for (const frame of frames) {
    expectBeside(frame, RIGHT, width);
  }
  expectNear(frames.at(-1)?.[1]?.x, start);
  await expectOnPage(page, 15);
});

test("springs both pages back together after a drag short of the turn", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  const start = await leftOf(shownPage(page, 14));
  const width = await pageAreaWidth(page);
  await dragBy(page, -SHORT_DRAG_PX);

  const { frames } = await framesOfASlowTurn(
    page,
    () => page.mouse.up(),
    [14, 15],
  );

  expectNear(frames[0]?.[0]?.x, start - SHORT_DRAG_PX);
  for (const frame of frames) {
    expectBeside(frame, RIGHT, width);
  }
  expectNear(frames.at(-1)?.[0]?.x, start);
  await expectOnPage(page, 14);
});

const TAP_TURNS = [
  {
    way: "a tap on the next page's side",
    turn: (page: Page) =>
      page.getByRole("button", { name: "Next page" }).click(),
  },
  {
    way: "the right arrow",
    turn: (page: Page) => page.keyboard.press("ArrowRight"),
  },
];

for (const { way, turn } of TAP_TURNS) {
  test(`slides the next page in from the right on ${way} with Slide`, async ({
    page,
  }) => {
    await openBookWith(page, { pageTurn: "slide" });
    await expectDecoded(page, 15);
    const start = await leftOf(shownPage(page, 14));
    const width = await pageAreaWidth(page);

    const { moving, frames } = await framesOfASlowTurn(
      page,
      () => turn(page),
      [14, 15],
    );

    expect(moving).toBeGreaterThan(0);
    expectNear(frames[0]?.[1]?.x, start + width);
    for (const frame of frames) {
      expectBeside(frame, RIGHT, width);
    }
    expectNear(frames.at(-1)?.[1]?.x, start);
    await expectOnPage(page, 15);
  });

  test(`swaps the page in one frame on ${way} with Instant`, async ({
    page,
  }) => {
    await openBookWith(page, {});
    const start = await leftOf(shownPage(page, 14));

    await turn(page);
    const { moving } = await framesOfTheTurn(page, [15]);

    expect(moving).toBe(0);
    await expectOnPage(page, 15);
    expectNear(await leftOf(shownPage(page, 15)), start);
  });
}

const STILL_READERS = [
  { why: "reduced motion", stored: {}, reducedMotion: "reduce" },
  {
    why: "the reader's animations off",
    stored: { [ANIMATIONS_STILL_KEY]: "reader" },
    reducedMotion: "no-preference",
  },
] as const;

for (const { why, stored, reducedMotion } of STILL_READERS) {
  test(`turns at once with Slide under ${why}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openBookWith(page, { pageTurn: "slide" }, { stored });
    const start = await leftOf(shownPage(page, 14));

    await page.keyboard.press("ArrowRight");
    const { moving } = await framesOfTheTurn(page, [15]);

    expect(moving).toBe(0);
    await expectOnPage(page, 15);
    expectNear(await leftOf(shownPage(page, 15)), start);
  });
}

test("slides the last page back in from the left on turning back from Up next", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await page.keyboard.press("End");
  await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
  const start = await leftOf(shownPage(page, PAGE_COUNT));
  const width = await pageAreaWidth(page);
  await page.keyboard.press("ArrowRight");
  await expect(upNext(page)).toBeVisible();
  await finishSlides(page);

  const { moving, frames } = await framesOfASlowTurn(
    page,
    () => page.keyboard.press("ArrowLeft"),
    [PAGE_COUNT],
  );

  expect(moving).toBeGreaterThan(0);
  expectNear(frames[0]?.[0]?.x, start - width);
  expectNear(frames.at(-1)?.[0]?.x, start);
});

test("brings the last page back from the left with a drag back from Up next", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await page.keyboard.press("End");
  await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
  const start = await leftOf(shownPage(page, PAGE_COUNT));
  const width = await pageAreaWidth(page);
  await page.keyboard.press("ArrowRight");
  await expect(upNext(page)).toBeVisible();
  await finishSlides(page);

  const { frames } = await framesOfASlowTurn(
    page,
    () => dragUnderneath(page, DRAG_PX),
    [PAGE_COUNT],
  );

  expectNear(frames[0]?.[0]?.x, start - width + DRAG_PX);
  expectNear(frames.at(-1)?.[0]?.x, start);
  await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
});

test.describe("two pages at a time", () => {
  test("covers each page of the pair at rest with the page or its loading fill", async ({
    page,
  }) => {
    await letDecodesRunLate(page);
    await openBookWith(page, { pageTurn: "slide", layout: "two" });
    await expect(shownPage(page, 15)).toBeVisible();
    await expectDecoded(page, 17);
    await decodeLate(page, [17], DECODE_PAST_THE_WAIT_MS);
    await recordBarePages(page);

    await page.keyboard.press("ArrowRight");

    await expectOnPage(page, 16);
    await expect.poll(() => decodedAt(page, 17)).toBeDefined();
    const bare = await stopRecordingBarePages(page);
    expect(bare).toEqual([]);
  });

  for (const { turn, to, drag, side } of [
    { turn: "next", to: 16, drag: -DRAG_PX, side: RIGHT },
    { turn: "previous", to: 12, drag: DRAG_PX, side: LEFT },
  ] as const) {
    test(`moves the ${turn} pair as one page beside the pair shown`, async ({
      page,
    }) => {
      await openBookWith(page, { pageTurn: "slide", layout: "two" });
      await expect(shownPage(page, 15)).toBeVisible();
      await expectDecoded(page, to);
      await expectDecoded(page, to + 1);
      const width = await pageAreaWidth(page);

      await dragBy(page, drag);

      await expect(anyPage(page, to)).toBeVisible();
      await expect(anyPage(page, to + 1)).toBeVisible();
      const first = await leftOf(shownPage(page, 14));
      expectNear(await leftOf(anyPage(page, to)), first + side * width);
      expectNear(
        (await leftOf(anyPage(page, to + 1))) -
          (await leftOf(anyPage(page, to))),
        (await leftOf(shownPage(page, 15))) - first,
      );
    });
  }
});

test("pans rather than slides when pinched in", async ({ page }) => {
  await openBookWith(page, { pageTurn: "slide" });
  const start = await leftOf(shownPage(page, 14));
  await pinchTo(page, 2);

  await dragBy(page, -DRAG_PX);

  expect(await leftOf(shownPage(page, 14))).toBe(start);
  await expect(anyPage(page, 15)).toBeHidden();
  await expect(anyPage(page, 13)).toBeHidden();
  await page.mouse.up();
  await expectOnPage(page, 14);
});

test("pans rather than turns after a double tap zooms the page in", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await page
    .getByRole("button", { name: /^(Show|Hide) the controls$/ })
    .dblclick();
  await expect(page.getByText("200%", { exact: false })).toBeVisible();
  await expect(page.locator("[data-tap-zones]")).toHaveCSS(
    "touch-action",
    "pan-x pan-y",
  );
  const start = await leftOf(shownPage(page, 14));

  await dragBy(page, -DRAG_PX);

  expect(await leftOf(shownPage(page, 14))).toBe(start);
  await expect(anyPage(page, 15)).toBeHidden();
  await page.mouse.up();
  await expectOnPage(page, 14);
});

test("keeps a tapped slide running while the pointer moves with no button down", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await slowSlides(page);
  await expectDecoded(page, 15);
  const start = await leftOf(shownPage(page, 14));
  const width = await pageAreaWidth(page);
  const next = page.getByRole("button", { name: "Next page" });
  await next.click();
  const box = await next.boundingBox();
  if (box === null) {
    throw new Error("the next page zone is not on screen");
  }

  await page.mouse.move(
    box.x + box.width / 2 + SMALL_MOVE_PX,
    box.y + box.height / 2 + SMALL_MOVE_PX,
  );
  const { moving, frames } = await framesOfTheTurn(page, [14, 15]);

  expect(moving).toBeGreaterThan(0);
  expectNear(frames[0]?.[1]?.x, start + width);
  expectBeside(frames[2] ?? [], RIGHT, width);
});

test("picks a slide up where it is when a drag starts during it", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await slowSlides(page);
  await expectDecoded(page, 15);
  await page.keyboard.press("ArrowRight");
  await holdSlidesAt(page, MID_TURN[0]);
  const held = await leftOf(shownPage(page, 15));

  await dragBy(page, -DRAG_PX);

  expectNear(await leftOf(shownPage(page, 15)), held - DRAG_PX);
});

test("covers the screen with pages through two turns a moment apart", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await slowSlides(page);
  await expectDecoded(page, 15);
  await expectDecoded(page, 16);
  await page.keyboard.press("ArrowRight");
  await holdSlidesAt(page, QUICK_TURN_MS / SLIDE_MS);

  await page.keyboard.press("ArrowRight");
  const seen = await cellsOfTheTurn(page);

  expect(seen.map(({ gaps }) => gaps)).toEqual(TURN_SHARES.map(() => 0));
  await expectOnPage(page, 16);
});

test("paints only the pages on screen, at rest and mid-turn", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  const atRest = await cellsOfTheTurn(page, AT_REST);

  await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
  const midTurn = await cellsOfTheTurn(page, MID_TURN);

  expect([...atRest, ...midTurn]).toEqual([
    { gaps: 0, offScreen: 0 },
    { gaps: 0, offScreen: 0 },
  ]);
});

test.describe("the first book of a series", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => ({ ...readerBook(OPENING), previous: null }),
    },
  });

  test("draws nothing before the first page and springs it back after a drag back", async ({
    page,
  }) => {
    await openBookWith(page, { pageTurn: "slide" });
    await page.keyboard.press("Home");
    await expect(shownPage(page, 1)).toBeVisible();
    const start = await leftOf(shownPage(page, 1));

    await dragBy(page, DRAG_PX);
    const dragged = await cellsOfTheTurn(page, AT_REST);
    expectNear(await leftOf(shownPage(page, 1)), start + DRAG_PX);
    const { frames } = await framesOfASlowTurn(
      page,
      () => page.mouse.up(),
      [1],
    );

    expect(dragged.map(({ offScreen }) => offScreen)).toEqual([0]);
    expectNear(frames[0]?.[0]?.x, start + DRAG_PX);
    expectNear(frames.at(-1)?.[0]?.x, start);
    await expectOnPage(page, 1);
  });

  test("leaves no slide waiting after a turn that moves nothing", async ({
    page,
  }) => {
    await openBookWith(page, { pageTurn: "slide" });
    await page.keyboard.press("Home");
    await expect(shownPage(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    const size = page.viewportSize();
    if (size === null) {
      throw new Error("the page has no viewport size");
    }

    await page.setViewportSize({
      width: size.width - SMALL_MOVE_PX,
      height: size.height,
    });
    const { moving } = await framesOfTheTurn(page, [1]);

    expect(moving).toBe(0);
  });
});

test("waits for the page it slides to from rest to decode before sliding", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await page.clock.install();
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  await pauseTheClock(page);
  await decodeLate(page, [15], DECODE_WITHIN_THE_WAIT_MS);
  await recordFirstSlide(page);

  await page.keyboard.press("ArrowRight");

  await expectOnPage(page, 15);
  await expect.poll(() => isHeldDecoded(page, 15)).toBe(true);
  await page.clock.runFor(DECODE_WITHIN_THE_WAIT_MS - 1);
  expect(await hasSlid(page)).toBe(false);
  await page.clock.runFor(1);
  await expect.poll(() => hasSlid(page)).toBe(true);
});

test("slides a page still decoding in on its loading fill, its spinner following", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  await decodeLate(page, [15], DECODE_PAST_THE_WAIT_MS);
  await recordBarePages(page);
  await recordSpinners(page);

  await page.keyboard.press("ArrowRight");

  await expectOnPage(page, 15);
  await expect.poll(() => decodedAt(page, 15)).toBeDefined();
  await settle(page.getByRole("main"));
  const bare = await stopRecordingBarePages(page);
  const spinning = await stopRecordingSpinners(page);
  expect(bare).toEqual([]);
  expect(spinning).toBeGreaterThan(0);
});

test("leaves no bare place for a page swiped to that decodes as it slides in", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  await decodeLate(page, [15], QUICK_DECODE_MS);
  await recordBarePages(page);

  await dragBy(page, -DRAG_PX);
  await page.mouse.up();

  await expectOnPage(page, 15);
  await expect.poll(() => decodedAt(page, 15)).toBeDefined();
  await settle(page.getByRole("main"));
  expect(await stopRecordingBarePages(page)).toEqual([]);
});

test("brings a page dragged into view in on its fill with no spinner when it decodes quickly", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await openBookWith(page, { pageTurn: "slide" });
  await expectDecoded(page, 15);
  await decodeLate(page, [15], QUICK_DECODE_MS);
  await recordSpinners(page);

  await dragBy(page, -DRAG_PX);
  await page.waitForTimeout(HOLD_MS);

  const spinning = await stopRecordingSpinners(page);
  await page.mouse.up();
  expect(spinning).toBe(0);
});

const BURSTS_ONTO_PAGES_ON_THEIR_WAY = [
  {
    way: "back",
    keys: ["ArrowLeft", "ArrowLeft", "ArrowLeft"],
    restsOn: 11,
  },
  {
    way: "forward",
    keys: ["ArrowRight", "ArrowRight", "ArrowRight"],
    restsOn: 17,
  },
  {
    way: "back and forth",
    keys: ["ArrowRight", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight"],
    restsOn: 15,
  },
] as const;

for (const { way, keys, restsOn } of BURSTS_ONTO_PAGES_ON_THEIR_WAY) {
  test(`covers each page on screen with the page or its loading fill through a burst of turns ${way} onto a page still on its way`, async ({
    page,
  }) => {
    const neverArriving = new Set<number>(
      BURSTS_ONTO_PAGES_ON_THEIR_WAY.map((burst) => burst.restsOn),
    );
    await openBookWith(
      page,
      { pageTurn: "slide" },
      {
        pageArrives: (index) =>
          neverArriving.has(index + 1)
            ? new Promise<void>(() => undefined)
            : Promise.resolve(),
      },
    );
    await recordBarePages(page);

    for (const key of keys) {
      await page.keyboard.press(key);
    }
    await expectOnPage(page, restsOn);
    await expect(
      page
        .getByRole("main")
        .getByRole("status")
        .filter({ hasText: `Loading page ${String(restsOn)}` }),
    ).toBeVisible();
    await framesPassed(page);

    const bare = await stopRecordingBarePages(page);
    expect(bare).toEqual([]);
  });
}

test("shows one spinner and one label for a pair still on its way at rest", async ({
  page,
}) => {
  const pair = new Set([16, 17]);
  await openBookWith(
    page,
    { pageTurn: "slide", layout: "two" },
    {
      pageArrives: (index) =>
        pair.has(index + 1)
          ? new Promise<void>(() => undefined)
          : Promise.resolve(),
    },
  );
  await expect(shownPage(page, 15)).toBeVisible();

  await page.keyboard.press("ArrowRight");

  await expectOnPage(page, 16);
  await expect(
    page
      .getByRole("main")
      .getByRole("status")
      .filter({ hasText: "Loading page 16" }),
  ).toBeVisible();
  await expect(
    page.getByRole("main").locator("[data-page-loading] > *"),
  ).toHaveCount(0);
});

async function expectDrawnAtRest(page: Page, number: number): Promise<void> {
  await expectOnPage(page, number);
  await expect.poll(() => pageDrawnAtRest(page)).toBe(number);
}

test("covers pages whose decode a new source overtakes and then draws them, through a burst of turns back", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await moveSourcesMidDecode(page, [13, 12, 11]);
  await openBookWith(page, { pageTurn: "slide" });
  await recordBarePages(page);

  for (const key of ["ArrowLeft", "ArrowLeft", "ArrowLeft"]) {
    await page.keyboard.press(key);
  }
  await expectOnPage(page, 11);
  await framesPassed(page);

  const bare = await stopRecordingBarePages(page);
  expect(bare).toEqual([]);
  await expectDrawnAtRest(page, 11);
});

test("covers pages whose decode a new source overtakes and then draws them, through a slide caught mid-way", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await moveSourcesMidDecode(page, [15, 16]);
  await openBookWith(page, { pageTurn: "slide" });
  await recordBarePages(page);

  await page.keyboard.press("ArrowRight");
  await framesPassed(page);
  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 16);
  await framesPassed(page);

  const bare = await stopRecordingBarePages(page);
  expect(bare).toEqual([]);
  await expectDrawnAtRest(page, 16);
});

test.describe("two pages at a time", () => {
  test("covers a pair whose decode a new source overtakes and then draws both pages", async ({
    page,
  }) => {
    await letDecodesRunLate(page);
    await moveSourcesMidDecode(page, [16, 17]);
    await openBookWith(page, { pageTurn: "slide", layout: "two" });
    await expect(shownPage(page, 15)).toBeVisible();
    await recordBarePages(page);

    await page.keyboard.press("ArrowRight");
    await expectOnPage(page, 16);
    await framesPassed(page);

    const bare = await stopRecordingBarePages(page);
    expect(bare).toEqual([]);
    await expect(shownPage(page, 16)).not.toHaveClass(/invisible/);
    await expect(shownPage(page, 17)).not.toHaveClass(/invisible/);
  });
});

test("covers a neighbour that failed to load with the page colour as a burst of turns slides it past", async ({
  page,
}) => {
  await openBookWith(
    page,
    { pageTurn: "slide" },
    { pageFails: (index) => index + 1 === 13 },
  );
  await recordBarePages(page);

  await page.keyboard.press("ArrowLeft");
  await framesPassed(page);
  await page.keyboard.press("ArrowLeft");
  await expectDrawnAtRest(page, 12);

  const bare = await stopRecordingBarePages(page);
  expect(bare).toEqual([]);
});

test.describe(
  "what a page that couldn't be shown says",
  { tag: "@native" },
  () => {
    const FAILED_PAGE = 13;

    function problemSaid(page: Page): Locator {
      return page.getByText("This page couldn’t be shown.");
    }

    async function openBesideFailedPage(page: Page): Promise<void> {
      await openBookWith(
        page,
        { pageTurn: "slide" },
        { pageFails: (index) => index + 1 === FAILED_PAGE },
      );
    }

    async function turnOntoFailedPage(page: Page): Promise<void> {
      await page.keyboard.press("ArrowLeft");
      await expectOnPage(page, FAILED_PAGE);
      await expectTurnOver(page);
      await expect(problemSaid(page)).toBeVisible();
    }

    test("moves with that page under a finger", async ({ page }) => {
      await openBesideFailedPage(page);
      await turnOntoFailedPage(page);
      const start = await leftOf(problemSaid(page));

      await dragBy(page, DRAG_PX);

      expectNear(await leftOf(problemSaid(page)), start + DRAG_PX);
      await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(
        1,
      );
    });

    test("slides away with that page, its buttons out of reach", async ({
      page,
    }) => {
      await openBesideFailedPage(page);
      await turnOntoFailedPage(page);
      const words = await leftOf(problemSaid(page));
      const artwork = await leftOf(anyPage(page, FAILED_PAGE));
      await slowSlides(page);

      await page.keyboard.press("ArrowLeft");
      await expectOnPage(page, FAILED_PAGE - 1);
      await expectSlidesStartTogether(page);
      await holdSlidesAt(page, CAUGHT_AT);

      await expect(problemSaid(page)).toBeVisible();
      const moved = (await leftOf(anyPage(page, FAILED_PAGE))) - artwork;
      expect(Math.abs(moved)).toBeGreaterThan(CLOSE_PX);
      expectNear((await leftOf(problemSaid(page))) - words, moved);
      await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(
        0,
      );
    });

    test("slides in with that page", async ({ page }) => {
      await openBesideFailedPage(page);
      await slowSlides(page);

      await page.keyboard.press("ArrowLeft");
      await expectOnPage(page, FAILED_PAGE);
      await holdSlidesAt(page, CAUGHT_AT);
      await expect(problemSaid(page)).toBeVisible();
      const words = await leftOf(problemSaid(page));
      const artwork = await leftOf(anyPage(page, FAILED_PAGE));
      await finishSlides(page);

      const moved = (await leftOf(anyPage(page, FAILED_PAGE))) - artwork;
      expect(Math.abs(moved)).toBeGreaterThan(CLOSE_PX);
      expectNear((await leftOf(problemSaid(page))) - words, moved);
    });
  },
);

test("shows a page that never decodes as one that couldn't be shown, covering it while it slides", async ({
  page,
}) => {
  await letDecodesRunLate(page);
  await refuseDecodes(page, [13, 12]);
  await openBookWith(page, { pageTurn: "slide" });
  await recordBarePages(page);

  await page.keyboard.press("ArrowLeft");
  await framesPassed(page);
  await page.keyboard.press("ArrowLeft");
  await expectOnPage(page, 12);
  await expect(
    page.getByRole("heading", { name: "This page couldn’t be shown." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

  const bare = await stopRecordingBarePages(page);
  expect(bare).toEqual([]);
  await expect(page.getByText("This page couldn’t be shown.")).toHaveCount(1);
});

function pageFailingFirst(failures: number): (index: number) => boolean {
  let asks = 0;
  return (index) => {
    if (index + 1 !== 15) {
      return false;
    }
    asks += 1;
    return asks <= failures;
  };
}

async function watchFocusOnTheBody(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafFocusOnBodyFrames = 0;
    const watch = (): void => {
      if (document.activeElement === document.body) {
        window.omnileafFocusOnBodyFrames =
          (window.omnileafFocusOnBodyFrames ?? 0) + 1;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
}

async function pressOnFailedPage(page: Page, name: string): Promise<Locator> {
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("This page couldn’t be shown.")).toBeVisible();
  const button = page
    .getByRole("main")
    .locator("section")
    .getByRole("button", { name });
  await button.focus();
  await watchFocusOnTheBody(page);
  await page.keyboard.press("Enter");
  return button;
}

async function tryAgainFromTheKeyboard(page: Page): Promise<Locator> {
  return pressOnFailedPage(page, "Try again");
}

function framesWithFocusOnTheBody(page: Page): Promise<number> {
  return page.evaluate(() => window.omnileafFocusOnBodyFrames ?? 0);
}

test(
  "keeps focus on Try again from the keyboard while it asks again, and says so",
  { tag: "@native" },
  async ({ page }) => {
    await openBookWith(
      page,
      {},
      { pageArrives: neverFrom(15), pageFails: pageFailingFirst(2) },
    );

    const tryAgain = await tryAgainFromTheKeyboard(page);

    await expect(
      page.getByRole("status").filter({ hasText: "Loading page 15" }),
    ).toBeVisible();
    await expect(tryAgain).toBeFocused();
    await expect(tryAgain).toHaveAttribute("aria-disabled", "true");
    expect(await framesWithFocusOnTheBody(page)).toBe(0);
  },
);

test(
  "keeps focus on Try again from the keyboard when the page fails again",
  { tag: "@native" },
  async ({ page }) => {
    await openBookWith(
      page,
      {},
      { pageFails: pageFailingFirst(Number.POSITIVE_INFINITY) },
    );

    const tryAgain = await tryAgainFromTheKeyboard(page);
    await framesPassed(page);

    await expect(page.getByText("This page couldn’t be shown.")).toBeVisible();
    await expect(tryAgain).toBeFocused();
    await expect(tryAgain).not.toHaveAttribute("aria-disabled");
    expect(await framesWithFocusOnTheBody(page)).toBe(0);
  },
);

test(
  "moves focus to the reader's heading from the keyboard once the page asked for again arrives",
  { tag: "@native" },
  async ({ page }) => {
    await openBookWith(page, {}, { pageFails: pageFailingFirst(2) });

    await tryAgainFromTheKeyboard(page);
    await expectDecoded(page, 15);

    await expect(page.locator("main h1")).toBeFocused();
    expect(await framesWithFocusOnTheBody(page)).toBe(0);
  },
);

test(
  "moves focus to the reader's heading from the keyboard once Next page turns on",
  { tag: "@native" },
  async ({ page }) => {
    await openBookWith(
      page,
      {},
      { pageFails: pageFailingFirst(Number.POSITIVE_INFINITY) },
    );

    await pressOnFailedPage(page, "Next page");
    await expectOnPage(page, 16);

    await expect(page.locator("main h1")).toBeFocused();
    expect(await framesWithFocusOnTheBody(page)).toBe(0);
  },
);

test.describe("two pages at a time", () => {
  test("says which page of the pair couldn't be shown and asks for that page again", async ({
    page,
  }) => {
    let asksForPage17 = 0;
    await openBookWith(
      page,
      { pageTurn: "slide", layout: "two" },
      {
        pageFails: (index) => {
          if (index + 1 !== 17) {
            return false;
          }
          asksForPage17 += 1;
          return true;
        },
      },
    );
    await expect(shownPage(page, 15)).toBeVisible();

    await page.keyboard.press("ArrowRight");
    await expectOnPage(page, 16);
    await expect(page.getByText(/^Page 17 may be damaged\./)).toBeVisible();
    const asked = asksForPage17;
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.poll(() => asksForPage17).toBeGreaterThan(asked);
  });
});

const LOADING_AT_REST = [
  { pages: "a page", layout: "one", missing: [15], says: 15, kept: [14] },
  {
    pages: "the first page of a pair",
    layout: "two",
    missing: [16],
    says: 16,
    kept: [14, 15],
  },
  {
    pages: "the second page of a pair",
    layout: "two",
    missing: [17],
    says: 17,
    kept: [14, 15],
  },
  {
    pages: "both pages of a pair",
    layout: "two",
    missing: [16, 17],
    says: 16,
    kept: [14, 15],
  },
] as const;

const DIRECTIONS = [
  { direction: "leftToRight", next: "ArrowRight" },
  { direction: "rightToLeft", next: "ArrowLeft" },
] as const;

const LONGEST_DECODE_WAIT_MS = 250;
const SPINNER_DELAY_MS = 100;
const STEADY_TURN_MS = 200;
const QUICK_TURNS = 5;
const QUICK_TURN_GAP_MS = 60;
const SLIDER_STEPS = 4;
const SLIDER_STEP_MS = 150;
const TURNS_BEFORE_THE_LAYOUT_CHANGES = 5;

for (const { direction, next } of DIRECTIONS) {
  test.describe(`a book read ${direction}`, () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND, OPENING),
        openBook: () => ({
          ...readerBook(OPENING),
          readingDirection: direction,
        }),
      },
    });

    for (const { pages, layout, missing, says, kept } of LOADING_AT_REST) {
      test(`says once that ${pages} still on its way is loading, only after the last page is kept up a moment`, async ({
        page,
      }) => {
        const neverArriving = new Set<number>(missing);
        await openBookOnAPausedClock(
          page,
          { layout },
          {
            pageArrives: (index) =>
              neverArriving.has(index + 1)
                ? new Promise<void>(() => undefined)
                : Promise.resolve(),
          },
        );
        const labels = loadingSaid(page);

        await page.keyboard.press(next);
        await expectOnPage(page, layout === "two" ? 16 : 15);
        await expect(labels).toHaveCount(0);
        await page.clock.runFor(LONGEST_DECODE_WAIT_MS - 1);
        await expect(labels).toHaveCount(0);
        for (const number of kept) {
          await expect(anyPage(page, number)).toBeVisible();
        }
        await page.clock.runFor(1);

        await expect(labels).toHaveText([`Loading page ${String(says)}`]);
        for (const number of kept) {
          await expect(anyPage(page, number)).toBeHidden();
        }
        await expect(
          page.getByRole("main").locator("[data-page-loading] > *"),
        ).toHaveCount(0);
      });
    }
  });
}

function neverFrom(first: number): (index: number) => Promise<void> {
  return (index) =>
    index + 1 >= first ? new Promise<void>(() => undefined) : Promise.resolve();
}

function loadingSaid(page: Page): Locator {
  return page
    .getByRole("main")
    .getByText(LOADING_A_PAGE)
    .filter({ visible: true });
}

test("lets go of the page kept up a moment after the first turn onto a page on its way, however steadily the turns go on", async ({
  page,
}) => {
  await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });

  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 15);
  await page.clock.runFor(STEADY_TURN_MS);
  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 16);
  await expect(anyPage(page, 14)).toBeVisible();
  await page.clock.runFor(LONGEST_DECODE_WAIT_MS - STEADY_TURN_MS);

  await expect(loadingSaid(page)).toHaveText(["Loading page 16"]);
  await expect(anyPage(page, 14)).toHaveCount(0);
});

test("says a page is on its way as soon as the page kept up is let go, though the turns come quicker than the spinner's delay", async ({
  page,
}) => {
  await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });

  for (let turn = 0; turn < QUICK_TURNS; turn += 1) {
    await page.keyboard.press("ArrowRight");
    await expectOnPage(page, 15 + turn);
    await page.clock.runFor(QUICK_TURN_GAP_MS);
  }

  await expect(loadingSaid(page)).toHaveText([
    `Loading page ${String(14 + QUICK_TURNS)}`,
  ]);
  await expect(anyPage(page, 14)).toHaveCount(0);
});

async function dragSliderOnePageAtATime(
  page: Page,
  stepMs: number,
): Promise<void> {
  const track = await page.getByRole("slider", { name: "Page" }).boundingBox();
  if (track === null) {
    throw new Error("the page slider is not on screen");
  }
  const y = track.y + track.height / 2;
  const atPage = (number: number): number =>
    track.x + (track.width * (number - 1)) / (PAGE_COUNT - 1);
  await page.mouse.move(atPage(14), y);
  await page.mouse.down();
  for (let step = 1; step <= SLIDER_STEPS; step += 1) {
    await page.mouse.move(atPage(14 + step), y);
    await page.clock.runFor(stepMs);
  }
}

test("keeps the open page through a drag of the slider, then says the page let go on is on its way, not the page before", async ({
  page,
}) => {
  await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });

  await dragSliderOnePageAtATime(page, SLIDER_STEP_MS);
  await page.clock.runFor(LONGEST_DECODE_WAIT_MS);
  await expectOnPage(page, 14 + SLIDER_STEPS);
  await expect(anyPage(page, 14)).toBeVisible();
  await expect(loadingSaid(page)).toHaveCount(0);
  await page.mouse.up();
  await page.clock.runFor(LONGEST_DECODE_WAIT_MS);

  await expect(loadingSaid(page)).toHaveText([
    `Loading page ${String(14 + SLIDER_STEPS)}`,
  ]);
  await expect(anyPage(page, 14)).toHaveCount(0);
});

test("lets go of the page kept up as soon as the layout changes", async ({
  page,
}) => {
  await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });
  for (let turn = 0; turn < TURNS_BEFORE_THE_LAYOUT_CHANGES; turn += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expectOnPage(page, 14 + TURNS_BEFORE_THE_LAYOUT_CHANGES);
  await expect(anyPage(page, 14)).toBeVisible();

  await page.getByRole("button", { name: "Show the controls" }).click();
  await page.getByRole("button", { name: /^Two pages/ }).click();

  await expect(anyPage(page, 14)).toHaveCount(0);
});

test("lets go of the page kept up a moment after it was kept, though a drag moved the pages meanwhile", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBookOnAPausedClock(
    page,
    { pageTurn: "slide" },
    { pageArrives: neverFrom(15) },
  );
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 16);

  await dragBy(page, -SHORT_DRAG_PX);
  await page.mouse.up();
  await page.clock.runFor(LONGEST_DECODE_WAIT_MS);

  await expect(loadingSaid(page)).toHaveText(["Loading page 16"]);
  await expect(anyPage(page, 14)).toHaveCount(0);
});

test("says at once that the page after a failed one is on its way, keeping no failed page up", async ({
  page,
}) => {
  await page.clock.install();
  await openBookWith(
    page,
    {},
    {
      pageArrives: neverFrom(16),
      pageFails: (index) => index + 1 === 15,
    },
  );
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/^Page 15 may be damaged\./)).toBeVisible();
  await pauseTheClock(page);

  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 16);

  await expect(anyPage(page, 15)).toBeHidden();
  await expect(loadingSaid(page)).toHaveText(["Loading page 16"]);
});

test("turns to a page that never arrives, showing it loading, and on past it", async ({
  page,
}) => {
  await openBookWith(
    page,
    { pageTurn: "slide" },
    {
      pageArrives: (index) =>
        index === NEVER_ARRIVING_PAGE - 1
          ? new Promise<void>(() => undefined)
          : Promise.resolve(),
    },
  );
  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, NEVER_ARRIVING_PAGE - 1);

  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, NEVER_ARRIVING_PAGE);
  await expect(
    page.getByText(`Loading page ${String(NEVER_ARRIVING_PAGE)}`),
  ).toBeVisible();
  await page.keyboard.press("ArrowRight");

  await expectOnPage(page, NEVER_ARRIVING_PAGE + 1);
  await expect.poll(() => pageDrawnAtRest(page)).toBe(NEVER_ARRIVING_PAGE + 1);
});

test("carries a slide caught mid-way straight on to a page still on its way", async ({
  page,
}) => {
  await openBookWith(
    page,
    { pageTurn: "slide" },
    {
      pageArrives: (index) =>
        index === NEVER_ARRIVING_PAGE - 1
          ? new Promise<void>(() => undefined)
          : Promise.resolve(),
    },
  );
  await slowSlides(page);
  await expectDecoded(page, NEVER_ARRIVING_PAGE - 1);
  await page.keyboard.press("ArrowRight");
  await holdSlidesAt(page, CAUGHT_AT);
  const held = await leftOf(shownPage(page, NEVER_ARRIVING_PAGE - 1));

  await page.keyboard.press("ArrowRight");
  const { moving, frames } = await framesOfTheTurn(page, [
    NEVER_ARRIVING_PAGE - 1,
  ]);

  expect(moving).toBeGreaterThan(0);
  expectNear(frames[0]?.[0]?.x, held);
});

test.describe("pages whose size is not known yet", () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND, OPENING),
      openBook: () => {
        const book = readerBook(OPENING);
        return {
          ...book,
          pages: book.pages.map((bookPage) => ({ ...bookPage, size: null })),
        };
      },
    },
  });

  test("sizes a page by its image once it has loaded, so fitting it to the width applies", async ({
    page,
  }) => {
    await openBookWith(page, { pageTurn: "slide", fit: "width" });
    const area = await page.locator("[data-shown-page]").boundingBox();

    await expect
      .poll(async () => {
        const box = await shownPage(page, 14).boundingBox();
        return box === null ? 0 : box.height / box.width;
      })
      .toBeCloseTo(PAGE_HEIGHT / PAGE_WIDTH);
    const box = await shownPage(page, 14).boundingBox();
    expect(
      Math.abs((box?.width ?? Number.NaN) - (area?.width ?? Number.NaN)),
    ).toBeLessThan(SCROLLBAR_ROOM_PX);
  });

  for (const { layout, shown } of [
    { layout: "one", shown: [14] },
    { layout: "two", shown: [14, 15] },
  ] as const) {
    test(`fits each page to the screen at rest, ${layout} at a time`, async ({
      page,
    }) => {
      await openBookWith(page, { pageTurn: "slide", layout });
      const area = await page.locator("[data-shown-page]").boundingBox();

      for (const number of shown) {
        const box = await shownPage(page, number).boundingBox();
        expect(box).not.toBeNull();
        expect(area).not.toBeNull();
        expect(box?.width ?? Number.NaN).toBeLessThanOrEqual(
          (area?.width ?? Number.NaN) / shown.length + CLOSE_PX,
        );
        expect(box?.height ?? Number.NaN).toBeLessThanOrEqual(
          (area?.height ?? Number.NaN) + CLOSE_PX,
        );
      }
    });
  }
});

async function expectZoomKeepsTheTappedPoint(page: Page): Promise<void> {
  await openBookWith(page, { pageTurn: "slide" });
  const middle = await page
    .getByRole("button", { name: /^(Show|Hide) the controls$/ })
    .boundingBox();
  const before = await shownPage(page, 14).boundingBox();
  const area = await page.locator("[data-shown-page]").boundingBox();
  if (middle === null || before === null || area === null) {
    throw new Error("the page is not on screen");
  }
  const point = {
    x: middle.x + middle.width * TAPPED_ACROSS,
    y: middle.y + middle.height * TAPPED_DOWN,
  };
  const share = {
    x: (point.x - before.x) / before.width,
    y: (point.y - before.y) / before.height,
  };

  await page.mouse.dblclick(point.x, point.y);
  await expect(page.getByText("200%", { exact: false })).toBeVisible();
  const after = await shownPage(page, 14).boundingBox();

  expect(after).not.toBeNull();
  const zoomed = after ?? before;
  expect(zoomed.width).toBeGreaterThan(area.width);
  expectNear(
    zoomed.x,
    heldPlace(point.x - share.x * zoomed.width, {
      start: area.x,
      room: area.width,
      size: zoomed.width,
    }),
  );
  expectNear(
    zoomed.y,
    heldPlace(point.y - share.y * zoomed.height, {
      start: area.y,
      room: area.height,
      size: zoomed.height,
    }),
  );
}

function heldPlace(
  wanted: number,
  { start, room, size }: { start: number; room: number; size: number },
): number {
  if (size <= room) {
    return start + (room - size) / 2;
  }
  return Math.min(start, Math.max(start + room - size, wanted));
}

test.describe("on a phone's screen", () => {
  test.use({ viewport: PHONE_SCREEN });

  test("keeps the double-tapped point under the pointer as the page zooms in", async ({
    page,
  }) => {
    await expectZoomKeepsTheTappedPoint(page);
  });
});

test("keeps sliding when a setting that leaves the pages in place changes", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await slowSlides(page);
  await expectDecoded(page, 15);
  await page.keyboard.press("ArrowRight");

  await page
    .getByRole("button", { name: "Light", exact: true })
    .first()
    .dispatchEvent("click");
  await expect(
    page.getByRole("button", { name: "Light", exact: true }).first(),
  ).toHaveAttribute("aria-pressed", "true");
  const { moving } = await framesOfTheTurn(page, [15]);

  expect(moving).toBeGreaterThan(0);
});

test("keeps sliding when a scrollbar takes room from the page area", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "slide" });
  await slowSlides(page);
  await expectDecoded(page, 15);
  const scroller = page.locator("[data-shown-page]");
  await page.keyboard.press("ArrowRight");

  await page.addStyleTag({ content: SCROLLBAR_ROOM_TAKEN });
  await expect
    .poll(() =>
      scroller.evaluate((element) =>
        element instanceof HTMLElement
          ? element.offsetWidth - element.clientWidth
          : 0,
      ),
    )
    .toBeGreaterThan(0);
  await page.evaluate(
    () =>
      new Promise((painted) => {
        requestAnimationFrame(() => requestAnimationFrame(painted));
      }),
  );
  const { moving } = await framesOfTheTurn(page, [15]);

  expect(moving).toBeGreaterThan(0);
});

test("slides pages after an update that found Instant left in the settings, until it is chosen again", async ({
  page,
}) => {
  await openBookWith(
    page,
    {},
    {
      stored: {
        [LOOK_KEY]: JSON.stringify({ fit: "screen", pageTurn: "instant" }),
      },
    },
  );

  await expectDecoded(page, 15);
  await recordFirstSlide(page);
  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 15);
  await expect.poll(() => hasSlid(page)).toBe(true);

  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  const pageTurn = page.getByRole("combobox", { name: "Page turn" });
  await expect(pageTurn).toHaveText("Normal · 350 ms");
  await pageTurn.click();
  await page.getByRole("option", { name: "Instant" }).click();
  await expect(pageTurn).toHaveText("Instant");
  expect(
    JSON.parse(
      (await page.evaluate((key) => localStorage.getItem(key), LOOK_KEY)) ??
        "{}",
    ),
  ).toMatchObject(INSTANT_TURNS);
});

test("chooses Fast in the Page turn menu and saves the selection", async ({
  page,
}) => {
  await openBookWith(page, { pageTurn: "normal" });
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const settings = page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
  await expect(settings).toBeVisible();
  await settle(settings);

  const pages = page.getByRole("region", { name: "Pages" });
  await expect(
    pages.getByRole("combobox", { name: "Tap zones" }),
  ).toBeVisible();
  const pageTurn = pages.getByRole("combobox", { name: "Page turn" });
  const help =
    (await page.locator("html").getAttribute("data-platform")) === "linux"
      ? LINUX_PAGE_TURN_HELP
      : PAGE_TURN_HELP;
  await expect(pages.getByText(help, { exact: true })).toBeVisible();
  await expect(pageTurn).toHaveAccessibleDescription(help);
  await expect(pageTurn).toHaveText("Normal · 350 ms");
  await pageTurn.click();
  const speeds = page.getByRole("listbox", { name: "Page turn" });
  await expect(speeds.getByRole("option")).toHaveText([
    "Instant",
    "Fast · 220 ms",
    "Normal · 350 ms",
    "Slow · 500 ms",
  ]);
  await expect(speeds.getByRole("option", { selected: true })).toHaveText(
    "Normal · 350 ms",
  );
  await speeds.getByRole("option", { name: "Fast · 220 ms" }).click();
  await expect(pageTurn).toHaveText("Fast · 220 ms");
  await expect(pages.getByText(help, { exact: true })).toBeVisible();
  await expect(pageTurn).toHaveAccessibleDescription(help);

  await expect
    .poll(
      async () =>
        JSON.parse(
          (await page.evaluate((key) => localStorage.getItem(key), LOOK_KEY)) ??
            "{}",
        ) as unknown,
    )
    .toMatchObject({ pageTurn: "fast" });
  await expect(
    page
      .getByRole("region", { name: "Screen" })
      .getByRole("switch", { name: "Keep the screen on" }),
  ).toBeVisible();
});

for (const { drift, way } of [
  { drift: 10, way: "with the turn" },
  { drift: -14, way: "against the turn" },
  { drift: 30, way: "with the turn" },
]) {
  test(`turns the page for a mouse press that drifts ${String(Math.abs(drift))} px ${way}`, async ({
    page,
  }) => {
    test.skip(viewportOf(page).width < EXPANDED_MIN_WIDTH, "a mouse's window");
    await openBookWith(page, { pageTurn: "slide" });
    const { x, y, width, height } = await boxOf(
      page.locator("[data-tap-zones]"),
    );
    const from = x + width * TAPPED_ACROSS;
    const down = y + height * TAPPED_DOWN;

    await page.mouse.move(from, down);
    await page.mouse.down();
    await page.mouse.move(from + drift, down, { steps: 3 });
    await page.mouse.up();

    await expect(shownPage(page, 15)).toBeVisible();
    await finishSlides(page);
    await expect(shownPage(page, 15)).toBeVisible();
  });
}

test.describe("turning between books", () => {
  const UP_NEXT = "[data-up-next]";
  const UP_NEXT_TITLE = "[data-up-next] h2";
  const LAST_PAGE = `main img[alt="Page ${String(PAGE_COUNT)}"]`;
  const FIRST_PAGE = 'main img[alt="Page 1"]';
  const BOOK_LOADING = "[data-book-loading]";
  const NEXT_CELL = '[data-shown-page] [data-turns="0"]';
  const LOADING_THE_NEXT_BOOKS_PAGE = /^Loading page 1$/;
  const LOADING_THE_FIRST_PAGE = /^Loading page 1$/;
  const LONGER_THAN_THE_SPINNER_WAITS_MS = 400;
  const NEXT_PAGE_COUNT = 184;
  const BLANK_INSET_PX = 8;
  const READ_NEXT_BOOK = { ...NEXT_BOOK, reading: { state: "read" } } as const;
  const SKIP_UP_NEXT_KEY = "omnileaf.skipUpNext";
  const SERIES_PAGE = new RegExp(`/series/${BOOK_SERIES_ID}$`);
  const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);
  const PREVIOUS_BOOK_PAGE = new RegExp(`/read/${PREVIOUS_BOOK.id}$`);
  const REOPENED_ON = 12;
  const BOOK_AFTER_NEXT = {
    ...NEXT_BOOK,
    id: "0190a3e4-0000-8000-8000-0000000000b3",
    title: "Sample Series 01 v04",
  } as const;
  let nextBookOpened: Promise<void> = Promise.resolve();
  let nextBookFailsWith: "bookNotFound" | "bookUnreadable" | undefined;
  let nextBookIs: Partial<ReturnType<typeof readerBook>> = {};
  let previousBookOpened: Promise<void> = Promise.resolve();
  let seriesRead: Promise<void> = Promise.resolve();
  let isNextBookMadeReady = true;
  let nextBookReadied: Promise<void> = Promise.resolve();

  test.afterEach(() => {
    isNextBookMadeReady = true;
    nextBookReadied = Promise.resolve();
    seriesRead = Promise.resolve();
    nextBookOpened = Promise.resolve();
    nextBookFailsWith = undefined;
    nextBookIs = {};
    previousBookOpened = Promise.resolve();
  });

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readyBook: async () => {
        await nextBookReadied;
        return isNextBookMadeReady;
      },
      seriesOverview: async (id) => {
        await seriesRead;
        return DEFAULT_BACKEND.seriesOverview(id);
      },
      openBook: async (id) => {
        if (id === NEXT_BOOK.id) {
          await nextBookOpened;
          if (nextBookFailsWith !== undefined) {
            throw new CommandFailure({
              code: nextBookFailsWith,
              message: "the next book didn't open",
            });
          }
        }
        if (id === PREVIOUS_BOOK.id) {
          await previousBookOpened;
        }
        return {
          ...readerBook(
            id === BOOK_ID || id === PREVIOUS_BOOK.id ? OPENING : NOT_STARTED,
          ),
          id,
          next: { ...NEXT_BOOK, pageCount: NEXT_PAGE_COUNT },
          ...(id === NEXT_BOOK.id ? nextBookIs : {}),
        };
      },
    },
  });

  interface Place {
    readonly x: number;
    readonly y: number;
    readonly isVisible: boolean;
  }

  function placesThroughTheTurn(
    page: Page,
    selectors: readonly string[],
  ): Promise<{ moving: number; frames: Place[][] }> {
    return page.evaluate(
      ({ wanted, shares }) => {
        const moving = document
          .getAnimations()
          .filter(
            (animation) =>
              animation.effect instanceof KeyframeEffect &&
              animation.effect
                .getKeyframes()
                .some((frame) => "translate" in frame),
          );
        for (const animation of moving) {
          animation.pause();
        }
        const placeOf = (selector: string): Place => {
          const element = document.querySelector(selector);
          if (element === null) {
            return { x: Number.NaN, y: Number.NaN, isVisible: false };
          }
          const box = element.getBoundingClientRect();
          return {
            x: box.x,
            y: box.y,
            isVisible: element.checkVisibility({ visibilityProperty: true }),
          };
        };
        const frames = shares.map((share) => {
          for (const animation of moving) {
            const duration = Number(
              animation.effect?.getTiming().duration ?? 0,
            );
            animation.currentTime = share * duration;
          }
          return wanted.map(placeOf);
        });
        for (const animation of moving) {
          animation.finish();
        }
        return { moving: moving.length, frames };
      },
      { wanted: selectors, shares: TURN_SHARES },
    );
  }

  /** SvelteKit keeps a history entry's page state flattened by devalue under its own key, so a flat value is read back by its index. */
  function entryState(page: Page, key: string): Promise<unknown> {
    return page.evaluate((wanted) => {
      const metadata: unknown = Reflect.get(
        Object(history.state),
        "sveltekit:metadata",
      );
      const serialized: unknown = Reflect.get(Object(metadata), "state");
      if (typeof serialized !== "string") {
        return undefined;
      }
      const flat: unknown = JSON.parse(serialized);
      if (!Array.isArray(flat)) {
        return undefined;
      }
      const values: readonly unknown[] = flat;
      const index: unknown = Reflect.get(Object(values[0]), wanted);
      return typeof index === "number" ? values[index] : undefined;
    }, key);
  }

  async function pageArea(page: Page): Promise<{ x: number; width: number }> {
    const box = await page.locator("[data-shown-page]").boundingBox();
    if (box === null) {
      throw new Error("the page area is not on screen");
    }
    return { x: box.x, width: box.width };
  }

  /** Reads the places in a drawn frame, as between frames WebKit places a slide just started earlier than one already running with the same start. */
  function placesNow(
    page: Page,
    selectors: readonly string[],
  ): Promise<{ x: number }[]> {
    return page.evaluate(async (wanted) => {
      await new Promise((drawn) => requestAnimationFrame(drawn));
      return wanted.map((selector) => ({
        x:
          document.querySelector(selector)?.getBoundingClientRect().x ??
          Number.NaN,
      }));
    }, selectors);
  }

  /** Looks on every frame at the words a loading page shows, which stay hidden while a page is not waited for long. */
  async function noteLoadingWords(page: Page): Promise<void> {
    await page.evaluate((loading) => {
      const noted: string[] = [];
      Object.assign(window, { loadingWords: noted });
      const look = () => {
        for (const words of document.querySelectorAll(`${loading} p`)) {
          if (words.checkVisibility()) {
            noted.push(words.textContent);
          }
        }
        requestAnimationFrame(look);
      };
      look();
    }, BOOK_LOADING);
  }

  function loadingWordsNoted(page: Page): Promise<string[]> {
    return page.evaluate(
      () => (window as unknown as { loadingWords: string[] }).loadingWords,
    );
  }

  async function placeOf(page: Page, selector: string): Promise<Place> {
    const [place] =
      (await placesThroughTheTurn(page, [selector])).frames[0] ?? [];
    if (place === undefined) {
      throw new Error(`nothing matches ${selector}`);
    }
    return place;
  }

  async function onTheLastPage(
    page: Page,
    look: object,
    opening?: Opening,
  ): Promise<void> {
    await openBookWith(page, look, opening);
    await page.keyboard.press("End");
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
    await finishSlides(page);
  }

  async function onUpNext(
    page: Page,
    look: object,
    opening?: Opening,
  ): Promise<void> {
    await onTheLastPage(page, look, opening);
    await page.keyboard.press("ArrowRight");
    await expect(upNext(page)).toBeVisible();
    const { x } = await pageArea(page);
    await expect
      .poll(async () => {
        await finishSlides(page);
        return Math.abs((await leftOf(page.locator(UP_NEXT))) - x);
      })
      .toBeLessThan(CLOSE_PX);
  }

  async function onUpNextOnAPausedClock(
    page: Page,
    opening?: Opening,
  ): Promise<void> {
    await page.clock.install();
    await onUpNext(page, { pageTurn: "slide" }, opening);
    await pauseTheClock(page);
    await slowSlides(page);
  }

  async function openWithinTheWait(
    page: Page,
    opening: PromiseWithResolvers<undefined>,
  ): Promise<void> {
    await expect(page.locator(BOOK_LOADING)).toBeAttached();
    await page.clock.runFor(LONGEST_DECODE_WAIT_MS - 1);
    opening.resolve(undefined);
    await expect(page.locator(BOOK_LOADING)).toHaveCount(0);
    await expect
      .poll(async () => {
        await page.clock.runFor(1);
        return slidesUnderWay(page);
      })
      .toBeGreaterThan(0);
  }

  async function onTheFirstPage(page: Page, look: object): Promise<void> {
    await openBookWith(page, look);
    await page.keyboard.press("Home");
    await expect(shownPage(page, 1)).toBeVisible();
    await finishSlides(page);
  }

  async function dragFrom(
    page: Page,
    target: Locator,
    across: number,
  ): Promise<void> {
    const box = await target.boundingBox();
    if (box === null) {
      throw new Error("the drag's start is not on screen");
    }
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + across, y, { steps: 5 });
  }

  async function expectBarsHidden(page: Page): Promise<void> {
    const shownNow = await page
      .getByRole("button", { name: "Hide the controls" })
      .count();
    expect(shownNow).toBe(0);
  }

  test("draws Up next beside the last page while a drag turns to it, both moving with the finger", async ({
    page,
  }) => {
    await onTheLastPage(page, { pageTurn: "slide" });
    const area = await pageArea(page);
    const start = await placeOf(page, LAST_PAGE);

    await dragBy(page, -DRAG_PX);

    const [last, next] =
      (await placesThroughTheTurn(page, [LAST_PAGE, UP_NEXT])).frames[0] ?? [];
    expect([last?.isVisible, next?.isVisible]).toEqual([true, true]);
    expectNear(last?.x, start.x - DRAG_PX);
    expectNear(next?.x, area.x + area.width - DRAG_PX);
  });

  test("carries the last page and Up next on together after a drag past the last page, Up next never moving down", async ({
    page,
  }) => {
    await onTheLastPage(page, { pageTurn: "slide" });
    const area = await pageArea(page);
    const margin = (await placeOf(page, LAST_PAGE)).x - area.x;
    await dragBy(page, -DRAG_PX);

    await turnSlowly(page, () => page.mouse.up());
    const { moving, frames } = await placesThroughTheTurn(page, [
      LAST_PAGE,
      UP_NEXT,
      UP_NEXT_TITLE,
    ]);
    const resting = await placeOf(page, UP_NEXT_TITLE);

    expect(moving).toBeGreaterThan(0);
    for (const [last, next, title] of frames) {
      expect([last?.isVisible, next?.isVisible]).toEqual([true, true]);
      expectNear(
        (next?.x ?? Number.NaN) - (last?.x ?? Number.NaN) + margin,
        area.width,
      );
      expectNear(title?.y, resting.y);
    }
    expectNear(frames.at(-1)?.[1]?.x, area.x);
  });

  test("slides Up next in on the right arrow with Slide", async ({ page }) => {
    await onTheLastPage(page, { pageTurn: "slide" });
    const area = await pageArea(page);

    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    const { moving, frames } = await placesThroughTheTurn(page, [UP_NEXT]);

    expect(moving).toBeGreaterThan(0);
    expectNear(frames[0]?.[0]?.x, area.x + area.width);
    expectNear(frames.at(-1)?.[0]?.x, area.x);
  });

  test("swaps Up next in at once on the right arrow with Instant", async ({
    page,
  }) => {
    await onTheLastPage(page, {});
    const area = await pageArea(page);

    await page.keyboard.press("ArrowRight");
    const { moving, frames } = await placesThroughTheTurn(page, [UP_NEXT]);

    expect(moving).toBe(0);
    expectNear(frames[0]?.[0]?.x, area.x);
  });

  test("swaps Up next in at once with Slide under reduced motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await onTheLastPage(page, { pageTurn: "slide" });
    const area = await pageArea(page);

    await page.keyboard.press("ArrowRight");
    const { moving, frames } = await placesThroughTheTurn(page, [UP_NEXT]);

    expect(moving).toBe(0);
    expectNear(frames[0]?.[0]?.x, area.x);
  });

  test("moves Up next with a drag that starts on its card and turns on from it", async ({
    page,
  }) => {
    await onUpNext(page, { pageTurn: "slide" });
    const area = await pageArea(page);

    await dragFrom(
      page,
      page.getByRole("heading", { level: 2, name: "Up next" }),
      -DRAG_PX,
    );

    expectNear((await placeOf(page, UP_NEXT)).x, area.x - DRAG_PX);
    await page.mouse.up();
    await finishSlides(page);
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
  });

  test("turns rather than presses a button a drag starts on, and presses it on a tap", async ({
    page,
  }) => {
    await onUpNext(page, { pageTurn: "slide" });
    const back = page.getByRole("link", { name: "Back to the series" });

    await dragFrom(page, back, DRAG_PX);
    await page.mouse.up();
    await finishSlides(page);

    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await finishSlides(page);
    await back.click();
    await expect(page).toHaveURL(SERIES_PAGE);
  });

  test("draws the previous book's loading page beside the first page while a drag turns back", async ({
    page,
  }) => {
    await onTheFirstPage(page, { pageTurn: "slide" });
    const area = await pageArea(page);

    await dragBy(page, DRAG_PX);

    const loading = await placeOf(page, BOOK_LOADING);
    expect(loading.isVisible).toBe(true);
    expectNear(loading.x, area.x - area.width + DRAG_PX);
  });

  test("slides back from the first page into the previous book, opening it on its last page with the bars hidden", async ({
    page,
  }) => {
    await onTheFirstPage(page, { pageTurn: "slide" });
    const area = await pageArea(page);

    await turnSlowly(page, () => page.keyboard.press("ArrowLeft"));
    const { moving, frames } = await placesThroughTheTurn(page, [
      FIRST_PAGE,
      BOOK_LOADING,
    ]);
    await expect(page).toHaveURL(PREVIOUS_BOOK_PAGE);
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();

    expect(moving).toBeGreaterThan(0);
    expectNear(frames.at(-1)?.[1]?.x, area.x);
    await expectOnPage(page, PAGE_COUNT);
    await expectBarsHidden(page);
  });

  test("slides the next book's own first page in, never its loading page, when that book is ready", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await onUpNextOnAPausedClock(page);
    const area = await pageArea(page);
    await noteLoadingWords(page);

    await page.keyboard.press("ArrowRight");
    await openWithinTheWait(page, opening);
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    const firstPage = await leftOf(page.locator(NEXT_CELL));
    const upNextLeft = await leftOf(page.locator(UP_NEXT));
    await page.clock.resume();
    await finishSlides(page);

    expect(firstPage).toBeGreaterThan(area.x);
    expect(firstPage).toBeLessThanOrEqual(area.x + area.width);
    expectNear(upNextLeft, firstPage - area.width);
    await expect(page.locator(UP_NEXT)).toHaveCount(0);
    await expect(page.locator(NEXT_CELL)).toHaveCount(1);
    expectNear((await placeOf(page, NEXT_CELL)).x, area.x);
    expect(await loadingWordsNoted(page)).toEqual([]);
    await expectBarsHidden(page);
  });

  test("goes on with the slide under way when a ready book opens later than the turn waits for it", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page.locator(BOOK_LOADING)).toBeVisible();
    await moveSlidesOnTo(page, CAUGHT_AT);
    const [before] = await placesNow(page, [UP_NEXT]);
    const started = await slideStarts(page);

    opening.resolve(undefined);
    await expect(shownPage(page, 1)).toBeVisible();

    const [after, firstPage] = await placesNow(page, [UP_NEXT, NEXT_CELL]);
    const { width } = await pageArea(page);
    expect(started).toHaveLength(1);
    expect(await slideStarts(page)).toEqual(started);
    expect(await leastSlideShare(page)).toBeGreaterThanOrEqual(CAUGHT_AT);
    expect(after?.x).toBeLessThanOrEqual(before?.x ?? Number.NaN);
    expectNear(after?.x, (firstPage?.x ?? Number.NaN) - width);
  });

  test("shows no loading page beside Up next while a drag turns on to a book that is ready", async ({
    page,
  }) => {
    await onUpNext(page, { pageTurn: "slide" });

    await dragBy(page, -DRAG_PX);
    await page.waitForTimeout(LONGER_THAN_THE_SPINNER_WAITS_MS);

    await expect(page.locator(BOOK_LOADING)).toBeVisible();
    await expect(page.locator(BOOK_LOADING)).toHaveText("");
  });

  function pagesDrawn(page: Page): Promise<string[]> {
    return page.locator("[data-shown-page] [data-turns]").evaluateAll((cells) =>
      cells
        .filter((cell) => {
          const { left, right } = cell.getBoundingClientRect();
          return cell.checkVisibility() && left < innerWidth && right > 0;
        })
        .map((cell) =>
          cell.querySelector("[data-up-next]") === null
            ? (cell.querySelector("img")?.alt ?? "")
            : "Up next",
        )
        .toSorted(),
    );
  }

  for (const { book, as, opensOn } of [
    {
      book: "reopened part way through",
      as: {
        reading: { state: "started", page: REOPENED_ON },
        startPage: REOPENED_ON - 1,
      },
      opensOn: REOPENED_ON,
    },
    {
      book: "that reads the other way",
      as: { readingDirection: "rightToLeft" },
      opensOn: 1,
    },
  ] as const) {
    test(`lands at once on a next book ${book}, drawing no page of it but the one it opens on`, async ({
      page,
    }) => {
      nextBookIs = as;
      await onUpNext(page, { pageTurn: "slide" });
      await slowSlides(page);

      await page.keyboard.press("ArrowRight");
      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
      await expect(shownPage(page, opensOn)).toBeVisible();

      expect(await pagesDrawn(page)).toEqual([`Page ${String(opensOn)}`]);
      expect(await slidesUnderWay(page)).toBe(0);
      await expect(page.locator(UP_NEXT)).toHaveCount(0);
      expectNear((await placeOf(page, NEXT_CELL)).x, (await pageArea(page)).x);
    });
  }

  test("lets go of a held next book's page from where it was held", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    opening.resolve(undefined);
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
    await moveSlidesOnTo(page, CAUGHT_AT);
    await dragBy(page, -SHORT_DRAG_PX);
    expect(await slidesUnderWay(page)).toBe(0);
    const [held] = await placesNow(page, [NEXT_CELL]);
    await page.mouse.up();
    await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);

    const [letGo] = await placesNow(page, [NEXT_CELL]);
    const { x } = await pageArea(page);
    const heldAcross = (held?.x ?? Number.NaN) - x;
    const letGoAcross = (letGo?.x ?? Number.NaN) - x;
    expect(heldAcross).toBeGreaterThan(CLOSE_PX);
    expect(letGoAcross).toBeLessThanOrEqual(heldAcross);
    expect(letGoAcross).toBeGreaterThan(heldAcross / 2);
  });

  test("stays in this book when turned straight back on the way to a next book that can't be got ready", async ({
    page,
  }) => {
    isNextBookMadeReady = false;
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));

    await page.keyboard.press("ArrowLeft");
    await finishSlides(page);

    await expect(upNext(page)).toBeVisible();
    await framesPassed(page);
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
  });

  test("waits as long as for a page before a ready next book that opens late slides in, and says so only once that moves", async ({
    page,
  }) => {
    nextBookOpened = new Promise(() => undefined);
    await onUpNextOnAPausedClock(page);
    const words = page.locator(`${BOOK_LOADING} p`);

    await page.keyboard.press("ArrowRight");
    await expect(page.locator(BOOK_LOADING)).toBeAttached();
    await page.clock.runFor(LONGEST_DECODE_WAIT_MS - 1);
    expect(await slidesUnderWay(page)).toBe(0);
    await page.clock.runFor(1);

    await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
    await page.clock.runFor(SPINNER_DELAY_MS - 1);
    await expect(words).toBeHidden();
    await page.clock.runFor(1);
    await expect(words).toBeVisible();
  });

  async function countWordsTakenAway(
    page: Page,
    words: Locator,
  ): Promise<() => Promise<number>> {
    const taken = await words.evaluateHandle((said) => {
      const seen = { count: 0 };
      new MutationObserver(() => {
        seen.count += said.checkVisibility() ? 0 : 1;
      }).observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true,
      });
      return seen;
    });
    return async () => {
      await framesPassed(page);
      await framesPassed(page);
      return taken.evaluate(({ count }) => count);
    };
  }

  for (const { turned, begin } of [
    {
      turned: "a key turned to it",
      begin: async (page: Page) => {
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
      },
    },
    {
      turned: "a finger began to drag it in",
      begin: (page: Page) => dragBy(page, -DRAG_PX),
    },
  ]) {
    test(
      `keeps saying that the next book is loading when that is got ready after ${turned}`,
      { tag: "@native" },
      async ({ page }) => {
        const readied = Promise.withResolvers<undefined>();
        nextBookReadied = readied.promise;
        nextBookOpened = new Promise(() => undefined);
        await onUpNextOnAPausedClock(page);
        const words = page.locator(`${BOOK_LOADING} p`);
        await begin(page);
        await page.clock.runFor(SPINNER_DELAY_MS);
        await expect(words).toBeVisible();
        const wordsTakenAway = await countWordsTakenAway(page, words);

        readied.resolve(undefined);
        await page.clock.resume();

        expect(await wordsTakenAway()).toBe(0);
        await page.mouse.up();
        expect(await wordsTakenAway()).toBe(0);
        await expect(words).toBeVisible();
      },
    );
  }

  test("goes on at once from where a swipe let go of it, though the next book opens late", async ({
    page,
  }) => {
    nextBookOpened = new Promise(() => undefined);
    await onUpNextOnAPausedClock(page);
    await dragBy(page, -DRAG_PX);
    const held = await leftOf(page.locator(BOOK_LOADING));

    await page.mouse.up();

    await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
    expect(await leftOf(page.locator(BOOK_LOADING))).toBeLessThanOrEqual(held);
    await expect(page.locator(`${BOOK_LOADING} p`)).toBeHidden();
  });

  async function swipeOn(page: Page): Promise<void> {
    await dragBy(page, -DRAG_PX);
    await page.mouse.up();
    await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
  }

  async function onUpNextBeforeALatePicture(page: Page): Promise<void> {
    await onUpNextOnAPausedClock(page, {
      pageArrives: (index) =>
        index === 0 ? new Promise(() => undefined) : Promise.resolve(),
    });
  }

  async function expectNextBookOpen(page: Page): Promise<void> {
    await expect(page.locator(`${NEXT_CELL} img[alt="Page 1"]`)).toBeAttached();
    await expect(page.locator(BOOK_LOADING)).toHaveCount(0);
  }

  for (const { by, turnOn } of [
    { by: "key", turnOn: (page: Page) => page.keyboard.press("ArrowRight") },
    {
      by: "tap",
      turnOn: async (page: Page) => {
        const { x, y, width, height } = await boxOf(
          page.locator("[data-tap-zones]"),
        );
        await page.mouse.click(
          x + width * TAPPED_AT_THE_EDGE,
          y + height * TAPPED_DOWN,
        );
      },
    },
  ]) {
    test(
      `waits after a ${by} for the first picture of a next book that is open already`,
      { tag: "@native" },
      async ({ page }) => {
        await onUpNextBeforeALatePicture(page);

        await turnOn(page);
        await expectNextBookOpen(page);

        await page.clock.runFor(LONGEST_DECODE_WAIT_MS - 1);
        expect(await slidesUnderWay(page)).toBe(0);
        await page.clock.runFor(1);
        await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
      },
    );
  }

  test(
    "goes on after a swipe into a next book that is open already, though its first picture is late",
    { tag: "@native" },
    async ({ page }) => {
      await onUpNextBeforeALatePicture(page);

      await swipeOn(page);
      await expectNextBookOpen(page);

      expect(await slidesUnderWay(page)).toBeGreaterThan(0);
    },
  );

  async function expectNothingOfTheTurnLeft(page: Page): Promise<void> {
    await expect(page.locator(UP_NEXT)).toHaveCount(0);
    await expect(page.locator(BOOK_LOADING)).not.toBeInViewport();
    await expect.poll(() => slidesUnderWay(page)).toBe(0);
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
  }

  for (const { book, code, says } of [
    {
      book: "has gone",
      code: "bookNotFound",
      says: "This book isn’t in your library",
    },
    {
      book: "can't be read",
      code: "bookUnreadable",
      says: "This book couldn’t be opened",
    },
  ] as const) {
    for (const when of ["while it slides in", "once it has landed"] as const) {
      test(`says so when the next book swiped to ${book}, heard ${when}`, async ({
        page,
      }) => {
        const opening = Promise.withResolvers<undefined>();
        nextBookOpened = opening.promise;
        nextBookFailsWith = code;
        await onUpNext(page, { pageTurn: "slide" });
        await slowSlides(page);
        await swipeOn(page);
        if (when === "once it has landed") {
          await finishSlides(page);
          await expect(page.locator(`${BOOK_LOADING} p`)).toBeVisible();
        }

        opening.resolve(undefined);

        await expect(page.getByRole("heading", { name: says })).toBeFocused();
        await expectNothingOfTheTurnLeft(page);
      });
    }
  }

  test("asks about a damaged next book swiped to, and reads it from its first page", async ({
    page,
  }) => {
    nextBookIs = {
      damage: { promisedPages: PAGE_COUNT + 1, cause: "archiveEndsEarly" },
    };
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await onUpNext(page, { pageTurn: "slide" });
    await slowSlides(page);
    await swipeOn(page);

    opening.resolve(undefined);
    await page.getByRole("button", { name: /pages that work$/ }).click();

    await expect(shownPage(page, 1)).toBeVisible();
    await expectNothingOfTheTurnLeft(page);
  });

  for (const { way, across } of [
    { way: "on", across: -DRAG_PX },
    { way: "back", across: DRAG_PX },
  ]) {
    for (const when of ["slides in", "has landed"] as const) {
      test(`opens the next book on its first page after a swipe ${way} while its loading page ${when}`, async ({
        page,
      }) => {
        const opening = Promise.withResolvers<undefined>();
        nextBookOpened = opening.promise;
        await onUpNext(page, { pageTurn: "slide" });
        await slowSlides(page);
        await swipeOn(page);
        if (when === "has landed") {
          await finishSlides(page);
          await expect(page.locator(`${BOOK_LOADING} p`)).toBeVisible();
        }

        await dragBy(page, across);
        await page.mouse.up();
        opening.resolve(undefined);

        await expect(shownPage(page, 1)).toBeVisible();
        await finishSlides(page);
        await expectNothingOfTheTurnLeft(page);
        await expect(page.locator(`${NEXT_CELL} img`)).toHaveAttribute(
          "alt",
          "Page 1",
        );
      });
    }
  }

  test("slides only the first page of a ready next book in when that opens within the wait", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await onUpNextOnAPausedClock(page);
    const loadingSlides = await countSlidesOf(page, BOOK_LOADING);

    await page.keyboard.press("ArrowRight");
    await openWithinTheWait(page, opening);

    expect(await loadingSlides()).toBe(0);
    await expect(shownPage(page, 1)).toBeVisible();
  });

  test("goes back to the series though the next book opens while the series is still being read", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    const reading = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    seriesRead = reading.promise;
    await onUpNext(page, { pageTurn: "slide" });
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);

    await page.keyboard.press("Escape");
    opening.resolve(undefined);

    await expect(page).toHaveURL(SERIES_PAGE);
    reading.resolve(undefined);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("leaves nothing of Up next behind when the next book opens just as the turn ends", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page.locator(BOOK_LOADING)).toBeVisible();
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (animation.effect?.getComputedTiming().endTime !== Infinity) {
          animation.onfinish = null;
          animation.finish();
        }
      }
    });

    opening.resolve(undefined);
    await expect(shownPage(page, 1)).toBeVisible();
    await framesPassed(page);

    await expect(page.locator(UP_NEXT)).toHaveCount(0);
  });

  test("opens the next book though its turn is never drawn, as while the app is hidden", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookOpened = opening.promise;
    await page.addInitScript(() => {
      const never = Promise.withResolvers<Animation>().promise;
      Object.defineProperty(Animation.prototype, "ready", { get: () => never });
    });
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page.locator(BOOK_LOADING)).toBeVisible();

    opening.resolve(undefined);

    await expect(shownPage(page, 1)).toBeVisible();
  });

  test("leaves nothing of Up next behind in a next book whose borders are cropped", async ({
    page,
  }) => {
    await onUpNext(page, { pageTurn: "slide", cropsBorders: true });
    await slowSlides(page);

    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();

    expect(await pagesDrawn(page)).toEqual(["Page 1"]);
    await expect(page.locator(UP_NEXT)).toHaveCount(0);
  });

  test("keeps the last page's own picture on screen as it slides away, never asking for it again", async ({
    page,
  }) => {
    await onTheLastPage(
      page,
      { pageTurn: "slide" },
      { stored: { [SKIP_UP_NEXT_KEY]: "on" } },
    );
    const asked: string[] = [];
    page.on("request", (request) => {
      asked.push(request.url());
    });

    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
    await framesPassed(page);

    expect(await pagesDrawn(page)).toEqual([
      "Page 1",
      `Page ${String(PAGE_COUNT)}`,
    ]);
    expect(
      asked.filter((url) => url.endsWith(`/${String(PAGE_COUNT - 1)}`)),
    ).toEqual([]);
  });

  test("leaves nothing of Up next behind when Home is pressed as the next book slides in", async ({
    page,
  }) => {
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    await expect(page.locator(UP_NEXT)).toHaveCount(1);

    await page.keyboard.press("Home");

    await expect(page.locator(UP_NEXT)).toHaveCount(0);
    await expect(shownPage(page, 1)).toBeVisible();
  });

  test("lands at once on a book turned into while a one-page book still slides in", async ({
    page,
  }) => {
    nextBookIs = {
      pages: readerBook(NOT_STARTED, 1).pages,
      next: BOOK_AFTER_NEXT,
    };
    await onTheLastPage(
      page,
      { pageTurn: "slide" },
      { stored: { [SKIP_UP_NEXT_KEY]: "on" } },
    );
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect.poll(() => pagesDrawn(page)).toContain("Page 1");
    await moveSlidesOnTo(page, CAUGHT_AT);

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_AFTER_NEXT.id}$`));
    await expect(shownPage(page, 1)).toBeVisible();
    expect(await slidesUnderWay(page)).toBe(0);
    expect(await pagesDrawn(page)).toEqual(["Page 1"]);
  });

  test("never brings Up next back when a damaged next book is read after all", async ({
    page,
  }) => {
    nextBookIs = {
      damage: { promisedPages: PAGE_COUNT + 1, cause: "archiveEndsEarly" },
    };
    await onUpNext(page, { pageTurn: "slide" });
    await slowSlides(page);
    await page.keyboard.press("ArrowRight");
    const readOn = page.getByRole("button", { name: /pages that work$/ });
    await expect(readOn).toBeVisible();
    await page.keyboard.press("Control+Shift+H");

    await readOn.click();

    await expect(shownPage(page, 1)).toBeVisible();
    await expect(page.locator(UP_NEXT)).toHaveCount(0);
    await expect(
      page.locator("[data-shown-page]").getByText(NEXT_BOOK.title),
    ).toHaveCount(0);
  });

  test("drops Up next at once when Screenshot mode comes on while the next book slides in", async ({
    page,
  }) => {
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(page.locator(UP_NEXT)).toHaveCount(1);

    await page.keyboard.press("Control+Shift+H");

    await expect(page.locator(UP_NEXT)).toHaveCount(0);
    expect(await slidesUnderWay(page)).toBeGreaterThan(0);
  });

  test("says no page is loading while resting on Up next", async ({ page }) => {
    await onUpNext(page, {});

    await page.waitForTimeout(LONGER_THAN_THE_SPINNER_WAITS_MS);

    await expect(page.getByText(LOADING_A_PAGE)).toHaveCount(0);
  });

  test("names only the next book's page as loading while that book opens", async ({
    page,
  }) => {
    nextBookOpened = new Promise(() => undefined);
    await onUpNext(page, {});

    await page.keyboard.press("ArrowRight");
    await expect(page.locator(BOOK_LOADING)).toBeVisible();
    await page.waitForTimeout(LONGER_THAN_THE_SPINNER_WAITS_MS);

    await expect(
      page
        .getByText(LOADING_A_PAGE)
        .filter({ hasNotText: LOADING_THE_NEXT_BOOKS_PAGE }),
    ).toHaveCount(0);
  });

  test("names the next book in the reader's heading while that book opens", async ({
    page,
  }) => {
    nextBookOpened = new Promise(() => undefined);
    await onUpNext(page, {});

    await page.keyboard.press("ArrowRight");
    await expect(page.locator(BOOK_LOADING)).toBeVisible();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      NEXT_BOOK.title,
    );
  });

  test("names the book before in the reader's heading while that book opens", async ({
    page,
  }) => {
    previousBookOpened = new Promise(() => undefined);
    await onTheFirstPage(page, {});

    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(BOOK_LOADING)).toBeVisible();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      PREVIOUS_BOOK.title,
    );
  });

  test("stops naming the first page as loading while the book before opens", async ({
    page,
  }) => {
    previousBookOpened = new Promise(() => undefined);
    await onTheFirstPage(page, {});

    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(BOOK_LOADING)).toBeVisible();
    await page.waitForTimeout(LONGER_THAN_THE_SPINNER_WAITS_MS);

    await expect(page.getByText(LOADING_THE_FIRST_PAGE)).toHaveCount(0);
  });

  test("shows the next book's loading page, with no bars, until the book opens", async ({
    page,
  }) => {
    let open = (): void => undefined;
    nextBookOpened = new Promise((opened) => {
      open = opened;
    });
    await onUpNext(page, {});

    await page.keyboard.press("ArrowRight");

    await expect(
      page.getByRole("status").filter({ hasText: "Loading page 1" }),
    ).toBeVisible();
    await expect(page.locator("main [data-reader-resting-count]")).toHaveText(
      `1 / ${String(NEXT_PAGE_COUNT)}`,
    );
    await expect(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    ).toHaveCount(0);
    open();
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    await expectBarsHidden(page);
  });

  test("never draws the bars while paging on into the next book", async ({
    page,
  }) => {
    await onUpNext(page, {});
    await expectBarsHidden(page);
    await page.evaluate(() => {
      document.addEventListener("transitionrun", ({ target, propertyName }) => {
        if (
          propertyName === "opacity" &&
          target instanceof HTMLElement &&
          target.matches("header, footer")
        ) {
          document.documentElement.dataset["barsFaded"] = target.localName;
        }
      });
    });

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    await expectBarsHidden(page);
    await expect(page.locator("html")).not.toHaveAttribute("data-bars-faded");
  });

  test("opens the next book with the bars hidden when Skip Up next is on", async ({
    page,
  }) => {
    await openBookWith(page, {}, { stored: { [SKIP_UP_NEXT_KEY]: "on" } });
    await page.keyboard.press("End");
    await expect(shownPage(page, PAGE_COUNT)).toBeVisible();

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();
    await expectBarsHidden(page);
  });

  test.describe("with a next book already read", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: async (id) => {
          if (id === NEXT_BOOK.id) {
            await nextBookOpened;
          }
          return {
            ...readerBook(OPENING),
            id,
            next: { ...READ_NEXT_BOOK, pageCount: NEXT_PAGE_COUNT },
          };
        },
      },
    });

    test("names the next book on its loading page, since the page it opens on is not known", async ({
      page,
    }) => {
      nextBookOpened = new Promise(() => undefined);
      await onUpNext(page, {});

      await page.keyboard.press("ArrowRight");

      await expect(page.locator(BOOK_LOADING)).toHaveText(READ_NEXT_BOOK.title);
    });
  });

  test("says the loading page in the reader's own status line, kept from before the turn", async ({
    page,
  }) => {
    nextBookOpened = new Promise(() => undefined);
    await onUpNext(page, {});
    const said = await page.locator("main p[role=status]").elementHandle();

    await page.keyboard.press("ArrowRight");

    await expect
      .poll(() => said.evaluate((status) => status.textContent))
      .toContain("Loading page 1");
  });

  test("moves focus to the reader's heading when turning back from Up next", async ({
    page,
  }) => {
    await onUpNext(page, {});

    await page.keyboard.press("ArrowLeft");

    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeFocused();
  });

  test("keeps the loading page still under a drag once the next book is opening", async ({
    page,
  }) => {
    nextBookOpened = new Promise(() => undefined);
    await onUpNext(page, { pageTurn: "slide" });
    await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
    await finishSlides(page);
    const area = await pageArea(page);

    await dragBy(page, DRAG_PX);

    expectNear((await placeOf(page, BOOK_LOADING)).x, area.x);
  });

  test("keeps no mark on the history entry of a book paged into once it has opened", async ({
    page,
  }) => {
    await onUpNext(page, {});
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(shownPage(page, 1)).toBeVisible();

    await expect.poll(() => entryState(page, "readerPagedInto")).not.toBe(true);
  });

  test("leaves Up next undimmed at the lowest light", async ({ page }) => {
    await onUpNext(page, {
      light: { isOn: true, brightness: 0, warmth: 0 },
    });
    const ground = await page
      .locator(UP_NEXT)
      .evaluate((upNext) => getComputedStyle(upNext).backgroundColor);
    const area = await pageArea(page);

    const pixels = await screenshotPixels(page, {
      x: area.x + area.width - BLANK_INSET_PX,
      y: BLANK_INSET_PX,
      width: 1,
      height: 1,
    });

    expect(pixelAt(pixels, 0, 0)).toEqual(await pixelOf(page, ground));
  });

  test.describe("read right to left", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: (id) => ({
          ...readerBook(OPENING),
          id,
          readingDirection: "rightToLeft",
        }),
      },
    });

    test("draws Up next on the left of the last page while a drag turns to it", async ({
      page,
    }) => {
      await onTheLastPage(page, { pageTurn: "slide" });
      const area = await pageArea(page);

      await dragBy(page, DRAG_PX);

      const next = await placeOf(page, UP_NEXT);
      expect(next.isVisible).toBe(true);
      expectNear(next.x, area.x - area.width + DRAG_PX);
    });

    test("slides back from the first page into the previous book from the right", async ({
      page,
    }) => {
      await onTheFirstPage(page, { pageTurn: "slide" });
      const area = await pageArea(page);

      await turnSlowly(page, () => page.keyboard.press("ArrowRight"));
      const { frames } = await placesThroughTheTurn(page, [BOOK_LOADING]);

      expectNear(frames[0]?.[0]?.x, area.x + area.width);
      expectNear(frames.at(-1)?.[0]?.x, area.x);
      await expect(page).toHaveURL(PREVIOUS_BOOK_PAGE);
    });
  });

  test.describe("two pages at a time", () => {
    test("draws Up next beside the last pair while a drag turns to it", async ({
      page,
    }) => {
      await onTheLastPage(page, { pageTurn: "slide", layout: "two" });
      const area = await pageArea(page);

      await dragBy(page, -DRAG_PX);

      expectNear(
        (await placeOf(page, UP_NEXT)).x,
        area.x + area.width - DRAG_PX,
      );
    });
  });
});

test("names the series under Apply to only while This series is chosen", async ({
  page,
}) => {
  test.skip(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH,
    "the panel beside the book shows no line under Apply to",
  );
  await openBookWith(page, {});
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const settings = page.getByRole("dialog", { name: "Reading settings" });
  await expect(settings).toBeVisible();
  await settle(settings);
  const applyTo = settings.getByRole("group", { name: "Apply to" });

  await applyTo.getByRole("radio", { name: "This series" }).click();
  await expect(settings.getByText(/^For .+ only\.$/)).toBeVisible();
  await expect(applyTo).toHaveAccessibleDescription(/^For .+ only\.$/);
  await applyTo.getByRole("radio", { name: "All series" }).click();

  await expect(settings.getByText(/^For .+ only\.$/)).toHaveCount(0);
  await expect(applyTo).toHaveAccessibleDescription("");
  await expect(settings.getByText(/^Changes here apply/)).toHaveCount(0);
});

const SLOW_PAGE_ON_GROUND_MS = 250;
const HELD_DRAG_PX = 120;
const BACK_IN_DRAG_PX = 300;
const WORDS_SHOW_MS = 120;
const THEMES_ON = { black: "dark", grey: "dark", white: "light" } as const;

declare global {
  interface Window {
    omnileafFocusOnBodyFrames?: number;
    omnileafGroundBatches?: string[][];
  }
}

async function slideOntoPageOnGround(page: Page): Promise<void> {
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(LONGEST_DECODE_WAIT_MS);
  await finishSlides(page);
  await expect(
    page.getByRole("main").getByRole("status").getByText(LOADING_A_PAGE),
  ).toBeVisible();
  await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS);
}

async function fingerOnPage(page: Page): Promise<Finger> {
  const box = await boxOf(page.locator("[data-tap-zones]"));
  return devToolsFinger(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { steps: 5 },
  );
}

async function wordsOnPage(
  page: Page,
  number: number,
): Promise<{ theme: string | null; isReadable: boolean }> {
  const words = pageBox(page, number)
    .locator("[data-page-loading]")
    .getByText(`Loading page ${String(number)}`);
  await expect(words).toBeVisible();
  const contrast = await contrastUnder(words);
  test.info().annotations.push({
    type: "contrast",
    description: `page ${String(number)}: ${contrast.toFixed(2)}`,
  });
  return {
    theme: await words.evaluate(
      (element) =>
        element.closest("[data-theme]")?.getAttribute("data-theme") ?? null,
    ),
    isReadable: contrast >= TEXT_CONTRAST,
  };
}
const BACKGROUNDS = ["black", "grey", "white"] as const;
const TEXT_CONTRAST = 4.5;
const INDICATOR_CONTRAST = 3;

function pageBox(page: Page, number: number): Locator {
  return anyPage(page, number).locator("..");
}

function isOnGround(page: Page, number: number): Promise<boolean> {
  return pageBox(page, number).evaluate(
    (box) =>
      box.hasAttribute("data-on-ground") &&
      /(,|\/)\s*0\)$|^transparent$/u.test(
        getComputedStyle(box).backgroundColor,
      ),
  );
}

function hasPageCell(page: Page, number: number): Promise<boolean> {
  return pageBox(page, number).evaluate(
    (box) =>
      !box.hasAttribute("data-on-ground") &&
      !/(,|\/)\s*0\)$|^transparent$/u.test(
        getComputedStyle(box).backgroundColor,
      ),
  );
}

const LIGHT_CELL_LUMINANCE = 0.8;

function cellLuminance(page: Page, number: number): Promise<number> {
  return pageBox(page, number).evaluate((box) => {
    const context = document.createElement("canvas").getContext("2d");
    if (context === null) {
      throw new Error("the page has no 2D canvas");
    }
    context.fillStyle = getComputedStyle(box).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(
      0,
      0,
      1,
      1,
    ).data;
    const linear = (channel: number): number => {
      const share = channel / 255;
      return share <= 0.04045
        ? share / 12.92
        : ((share + 0.055) / 1.055) ** 2.4;
    };
    return (
      0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
    );
  });
}

function pagesWithoutCell(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>('main img[alt^="Page "]')]
      .filter((image) => {
        const box = image.parentElement;
        return (
          box !== null &&
          (box.hasAttribute("data-on-ground") ||
            /(,|\/)\s*0\)$|^transparent$/u.test(
              getComputedStyle(box).backgroundColor,
            ))
        );
      })
      .map((image) => image.alt),
  );
}

function held(): {
  readonly arrives: Promise<void>;
  readonly arrive: () => void;
} {
  let arrive = (): void => undefined;
  const arrives = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrives, arrive };
}

function loadingIndicator(page: Page): Locator {
  return page
    .getByRole("main")
    .locator("[data-slot=loading-indicator]")
    .filter({ visible: true });
}

function indicatorAnimations(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation instanceof CSSAnimation &&
            animation.animationName.startsWith("indicator-"),
        ).length,
  );
}

async function turnOntoSaidSlowPage(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await page.clock.runFor(LONGEST_DECODE_WAIT_MS);
  await expect(loadingSaid(page)).toHaveCount(1);
}

test.describe(
  "a slow or failed page on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "an Android phone's page problems");
    });

    test("keeps a slow page's cell until it has said it is loading for 250 ms, then leaves it on the ground", async ({
      page,
    }) => {
      await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });
      await turnOntoSaidSlowPage(page, "ArrowRight");

      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS - 1);
      expect(await hasPageCell(page, 15)).toBe(true);
      await page.clock.runFor(1);

      expect(await isOnGround(page, 15)).toBe(true);
    });

    for (const background of BACKGROUNDS) {
      test(`keeps a slow page's words and loading indicator readable on the ${background} background before and after it leaves the cell`, async ({
        page,
      }) => {
        await openBookOnAPausedClock(
          page,
          { background },
          { pageArrives: neverFrom(15) },
        );
        await turnOntoSaidSlowPage(page, "ArrowRight");
        const words = loadingSaid(page);
        const indicator = loadingIndicator(page);

        const onTheCell = [
          await contrastUnder(words),
          await contrastUnder(indicator),
        ];
        await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS);
        expect(await isOnGround(page, 15)).toBe(true);
        const onTheGround = [
          await contrastUnder(words),
          await contrastUnder(indicator),
        ];

        for (const [text, mark] of [onTheCell, onTheGround]) {
          expect(text).toBeGreaterThanOrEqual(TEXT_CONTRAST);
          expect(mark).toBeGreaterThanOrEqual(INDICATOR_CONTRAST);
        }
      });
    }

    test("draws a held page's cell light on the white background, in the light surface's ink", async ({
      page,
    }) => {
      await openBookOnAPausedClock(
        page,
        { background: "white" },
        { pageArrives: neverFrom(15) },
      );
      await turnOntoSaidSlowPage(page, "ArrowRight");
      expect(await hasPageCell(page, 15)).toBe(true);
      const words = loadingSaid(page);

      const drawn = {
        cellLuminance: await cellLuminance(page, 15),
        theme: await words.evaluate(
          (element) =>
            element.closest("[data-theme]")?.getAttribute("data-theme") ?? null,
        ),
        words: await contrastUnder(words),
        indicator: await contrastUnder(loadingIndicator(page)),
      };
      test.info().annotations.push({
        type: "contrast",
        description: `words ${drawn.words.toFixed(2)}, indicator ${drawn.indicator.toFixed(2)}`,
      });

      expect(drawn.cellLuminance).toBeGreaterThan(LIGHT_CELL_LUMINANCE);
      expect(drawn.theme).toBe("light");
      expect(drawn.words).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      expect(drawn.indicator).toBeGreaterThanOrEqual(INDICATOR_CONTRAST);
    });

    test("draws a slow page's loading indicator 48px square with its words 16px under it", async ({
      page,
    }) => {
      await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });
      await turnOntoSaidSlowPage(page, "ArrowRight");

      const drawn = await loadingIndicator(page).evaluate(
        (indicator: HTMLElement) => {
          const words = indicator.parentElement?.querySelector("p");
          if (!(words instanceof HTMLElement)) {
            throw new Error("the slow page drew no words under its indicator");
          }
          return {
            size: [indicator.offsetWidth, indicator.offsetHeight],
            gap:
              words.offsetTop - (indicator.offsetTop + indicator.offsetHeight),
          };
        },
      );

      expect(drawn).toEqual({ size: [48, 48], gap: 16 });
    });

    test("stops the loading indicator's animations once the slow page arrives", async ({
      page,
    }) => {
      const fifteen = held();
      await openBookOnAPausedClock(
        page,
        {},
        {
          pageArrives: (index) =>
            index + 1 === 15 ? fifteen.arrives : Promise.resolve(),
        },
      );
      await turnOntoSaidSlowPage(page, "ArrowRight");
      await expect(loadingIndicator(page)).toHaveCount(1);
      const whileSlow = await indicatorAnimations(page);

      fifteen.arrive();
      await expectDecoded(page, 15);

      expect(whileSlow).toBeGreaterThan(0);
      await expect.poll(() => indicatorAnimations(page)).toBe(0);
    });

    test("never takes the cell from a slow page that arrives before its moment", async ({
      page,
    }) => {
      const fifteen = held();
      await openBookOnAPausedClock(
        page,
        {},
        {
          pageArrives: (index) =>
            index + 1 === 15 ? fifteen.arrives : Promise.resolve(),
        },
      );
      await turnOntoSaidSlowPage(page, "ArrowRight");
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS - 50);

      fifteen.arrive();
      await expectDecoded(page, 15);
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS);

      expect(await hasPageCell(page, 15)).toBe(true);
    });

    test("forgets a slow page's moment once the reader turns on from it", async ({
      page,
    }) => {
      await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });
      await turnOntoSaidSlowPage(page, "ArrowRight");
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS - 50);

      await page.keyboard.press("ArrowRight");
      await expectOnPage(page, 16);
      await page.clock.runFor(100);

      expect(await hasPageCell(page, 15)).toBe(true);
    });

    test("leaves no page without its cell through four quick turns back", async ({
      page,
    }) => {
      await openBookOnAPausedClock(
        page,
        {},
        {
          pageArrives: (index) =>
            index + 1 < 14
              ? new Promise<void>(() => undefined)
              : Promise.resolve(),
        },
      );
      const cellless: string[] = [];

      for (let turn = 1; turn <= 4; turn += 1) {
        await page.keyboard.press("ArrowLeft");
        await expectOnPage(page, 14 - turn);
        await page.clock.runFor(QUICK_TURN_GAP_MS);
        cellless.push(...(await pagesWithoutCell(page)));
      }
      while ((await loadingSaid(page).count()) === 0) {
        await page.clock.runFor(1);
      }
      cellless.push(...(await pagesWithoutCell(page)));
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS - 1);
      cellless.push(...(await pagesWithoutCell(page)));

      expect(cellless).toEqual([]);
    });

    test("keeps the second page of a pair on the ground when the first arrives late", async ({
      page,
    }) => {
      const sixteen = held();
      await openBookOnAPausedClock(
        page,
        { layout: "two" },
        {
          pageArrives: (index) =>
            index + 1 === 16
              ? sixteen.arrives
              : index + 1 > 16
                ? new Promise<void>(() => undefined)
                : Promise.resolve(),
        },
      );
      await turnOntoSaidSlowPage(page, "ArrowRight");
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS);
      expect(await isOnGround(page, 17)).toBe(true);

      sixteen.arrive();
      await expectDecoded(page, 16);
      const once = await isOnGround(page, 17);
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS);

      expect([once, await isOnGround(page, 17)]).toEqual([true, true]);
    });

    test("keeps a failed page on the ground while Try again asks for it again", async ({
      page,
    }) => {
      let asks = 0;
      await openBookOnAPausedClock(
        page,
        {},
        {
          pageArrives: neverFrom(15),
          pageFails: (index) => {
            if (index + 1 !== 15) {
              return false;
            }
            asks += 1;
            return asks <= 2;
          },
        },
      );
      await page.keyboard.press("ArrowRight");
      await expect(
        page.getByText("This page couldn’t be shown."),
      ).toBeVisible();
      expect(await isOnGround(page, 15)).toBe(true);

      await page
        .getByRole("region", { name: "This page couldn’t be shown." })
        .getByRole("button", { name: "Try again" })
        .click();

      await expect(page.getByText("This page couldn’t be shown.")).toHaveCount(
        0,
      );
      expect(await isOnGround(page, 15)).toBe(true);
    });

    test("lets a page on the ground slide away as it stood", async ({
      page,
    }) => {
      await openBookOnAPausedClock(page, {}, { pageArrives: neverFrom(15) });
      await turnOntoSaidSlowPage(page, "ArrowRight");
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS);
      expect(await isOnGround(page, 15)).toBe(true);

      await page.keyboard.press("ArrowLeft");
      await expectOnPage(page, 14);

      expect(await isOnGround(page, 15)).toBe(true);
    });

    for (const background of BACKGROUNDS) {
      test(`keeps the words on a page left on the ${background} background readable while a finger holds it mid-drag`, async ({
        page,
      }) => {
        await openBookOnAPausedClock(
          page,
          { background, pageTurn: "slide" },
          { pageArrives: neverFrom(15) },
        );
        await slideOntoPageOnGround(page);
        expect(await isOnGround(page, 15)).toBe(true);

        const finger = await fingerOnPage(page);
        await finger.to(-HELD_DRAG_PX);
        await page.clock.runFor(WORDS_SHOW_MS);

        expect(await wordsOnPage(page, 15)).toEqual({
          theme: THEMES_ON[background],
          isReadable: true,
        });
        await finger.release();
      });

      test(`keeps the words on a page left on the ${background} background readable as it slides back in`, async ({
        page,
      }) => {
        await openBookOnAPausedClock(
          page,
          { background, pageTurn: "slide" },
          { pageArrives: neverFrom(15) },
        );
        await slideOntoPageOnGround(page);
        await page.keyboard.press("ArrowLeft");
        await expectOnPage(page, 14);
        await finishSlides(page);
        expect(await isOnGround(page, 15)).toBe(true);

        const finger = await fingerOnPage(page);
        await finger.to(-BACK_IN_DRAG_PX);
        await page.clock.runFor(WORDS_SHOW_MS);

        expect(await wordsOnPage(page, 15)).toEqual({
          theme: THEMES_ON[background],
          isReadable: true,
        });
        await finger.release();
      });
    }

    test("moves both pages of a pair off their cells in the same frame", async ({
      page,
    }) => {
      await openBookOnAPausedClock(
        page,
        { layout: "two" },
        { pageArrives: neverFrom(16) },
      );
      await turnOntoSaidSlowPage(page, "ArrowRight");
      await page.clock.runFor(SLOW_PAGE_ON_GROUND_MS - 1);
      await page.evaluate(() => {
        window.omnileafGroundBatches = [];
        new MutationObserver((records) => {
          window.omnileafGroundBatches?.push(
            records
              .map((record) =>
                record.target instanceof Element
                  ? (record.target.querySelector("img")?.alt ?? "")
                  : "",
              )
              .filter((alt) => alt !== "")
              .sort(),
          );
        }).observe(document.querySelector("main") ?? document.body, {
          attributes: true,
          attributeFilter: ["data-on-ground"],
          subtree: true,
        });
      });

      await page.clock.runFor(1);

      expect(
        await page.evaluate(() =>
          (window.omnileafGroundBatches ?? []).filter(
            (batch) => batch.length > 0,
          ),
        ),
      ).toEqual([["Page 16", "Page 17"]]);
    });
  },
);
