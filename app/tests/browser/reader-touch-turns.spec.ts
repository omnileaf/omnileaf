import type { CDPSession, Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { fakeProtocolRoute } from "./fake-backend.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  LOADING_A_PAGE,
  NEXT_BOOK,
  NOT_STARTED,
  openLongStrip,
  PAGE_COUNT,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pageDrawnAtRest,
  pageIndexOf,
  readerBackend,
  readerBook,
  servePages,
  tallStripBackend,
  tallStripBook,
} from "./reader-book.ts";
import {
  HeldTime,
  slidesFollowTheClock,
  slidesUnderWay,
} from "./held-slides.ts";
import { recordBarePages, stopRecordingBarePages } from "./reader-paint.ts";
import { overTheZone } from "./reader-zone-point.ts";
import { stopTheClock } from "./stopped-clock.ts";

const LOOK_KEY = "omnileaf.readerSettings.all";
const GUIDES_SEEN = [
  "omnileaf.readerGuide.leftToRight",
  "omnileaf.readerGuide.rightToLeft",
];
const OPENING = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;
const JPEG_QUALITY = 0.92;
const CPU_SLOWDOWN = 4;
const QUICK_TAPS = 4;
const TAP_GAP_MS = 120;
const FRAMES_TO_SETTLE = 7;
const FRAMES_FOR_A_SCROLL = 2;
const COVER_SAMPLES = 20;
const PAN_ACROSS_PX = -120;
const PAN_DOWN_PX = -120;
const PAN_PAST_EDGE_PX = 3000;
const DRAG_STEPS = 12;
const CLOSE_PX = 4;
const LONG_BOOK_PAGES = 200;
const KEY_REPEATS = 60;
const FRAMES_PER_KEY_REPEAT = 2;
const FRAMES_BETWEEN_BURST_TAPS = 2;
const PAGE_ARRIVAL_MS = 300;
const LATE_PAGE_ARRIVAL_MS = 600;
const TAP_BURST = 12;
const TAP_BURST_GAP_MS = 40;
const PAGES_READ_ON = 12;
const EVEN_TAP_GAP_MS = 160;
const SLIDES_OVER_MS = 1000;
const MIDWAY_TAP_GAP_MS = 120;
const MIDWAY_CATCHES = 3;
const ALTERNATING_TAPS = 8;
const READ_AHEAD = [16, 17] as const;
const MOST_CELLS_DRAWN = 3;
const MOST_PAGES_HELD = 7;
const MOST_PAIR_PAGES_HELD = 10;
const WAIT_PAST_DOUBLE_TAP_MS = 600;
const DOUBLE_TAP_WINDOW_MS = 310;
const DOUBLE_TAP_GAPS_MS = [45, 256];
const LATE_SECOND_TAP_MS = 305;
const JUST_PAST_THE_WINDOW_MS = 311;
const JUST_BEFORE_THE_WINDOW_ENDS_MS = 309;
const HOLD_AHEAD_MS = 500;
const QUICK_DOUBLE_TAP_MS = 45;
const TAPS_APART_MS = 150;
const BUSY_MS = 400;
const TOUCH_HANDOVER_MS = 10;
const SHORT_DRAG_PX = -30;
const BUSY_REQUEST = "/busy-until-answered";
const EARLY_LANDINGS_MS = [0, 100, 300];
const FLICK_PX = -90;
const SWIPE_PX = 120;
const ABOVE_THE_NOTICES = 0.25;
const FRAME_MS = 16;
const FRAMES_TO_SET_OFF = 4;
const SMALL_PHONE = { width: 320, height: 640 } as const;
const BETWEEN_FLICKS_MS = 100;
const SECOND_FINGER_AWAY = { x: 60, y: 20 };
const OPENED_PX = [10, 20, 30, 40, 50] as const;
const FINGER_SLOP_PX = 20;
const AWAY_FROM_THE_TAP = { x: 60, y: 160 };
const ARROW_RIGHT = {
  key: "ArrowRight",
  code: "ArrowRight",
  windowsVirtualKeyCode: 39,
};
const ARROW_LEFT = {
  key: "ArrowLeft",
  code: "ArrowLeft",
  windowsVirtualKeyCode: 37,
};

test.use({ backend: readerBackend(DEFAULT_BACKEND, OPENING) });

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
  "real touches go through Chromium's DevTools protocol on a touch screen",
);

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Box extends Point {
  readonly width: number;
  readonly height: number;
}

interface PagesHeld {
  readonly mostDrawn: number;
  readonly mostMounted: number;
}

declare global {
  interface Window {
    omnileafGappedFrames?: number[];
    omnileafRecording?: boolean;
    omnileafControlsShown?: boolean;
    omnileafPagesHeld?: { mostDrawn: number; mostMounted: number };
    omnileafMostPainted?: number;
    omnileafHeldPages?: HTMLImageElement[];
    omnileafPresses?: { at: number; path: string }[];
    omnileafLifts?: number[];
  }
}

async function largeNoisePage(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(
    async ({ width, height, quality }) => {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("no 2d canvas to draw a large page");
      }
      const pixels = context.createImageData(width, height);
      const chunk = 65_536;
      for (let start = 0; start < pixels.data.length; start += chunk) {
        crypto.getRandomValues(
          pixels.data.subarray(
            start,
            Math.min(start + chunk, pixels.data.length),
          ),
        );
      }
      context.putImageData(pixels, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            resolve(reader.result);
          } else {
            reject(new Error("read the large page as text"));
          }
        };
        reader.onerror = () => {
          reject(new Error("read the large page"));
        };
        reader.readAsDataURL(blob);
      });
    },
    { width: PAGE_WIDTH, height: PAGE_HEIGHT, quality: JPEG_QUALITY },
  );
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

async function serveLargePages(page: Page): Promise<void> {
  const jpeg = await largeNoisePage(page);
  await servePages(page);
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    const index = pageIndexOf(route.request().url());
    if (index === undefined) {
      await route.fallback();
      return;
    }
    await route.fulfill({ contentType: "image/jpeg", body: jpeg });
  });
}

async function holdPages(
  page: Page,
  numbers: readonly number[],
): Promise<void> {
  await page.evaluate(
    (alts) => {
      window.omnileafHeldPages = alts.flatMap(
        (alt) =>
          document.querySelector<HTMLImageElement>(`main img[alt="${alt}"]`) ??
          [],
      );
    },
    numbers.map((number) => `Page ${String(number)}`),
  );
}

async function pagesStillHeld(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window.omnileafHeldPages ?? [])
      .filter((image) => image.isConnected)
      .map((image) => image.alt),
  );
}

async function openBookWith(page: Page, look: object): Promise<void> {
  await openBookOnItsWay(page, look);
  await expect(shownPage(page, 14)).toBeVisible();
}

/** Opens the book for a reader who chose Instant, unless `look` names another page turn. */
async function openBookOnItsWay(page: Page, look: object): Promise<void> {
  await page.addInitScript(
    ({ key, value, guides }) => {
      localStorage.setItem(key, value);
      for (const guide of guides) {
        localStorage.setItem(guide, "seen");
      }
    },
    {
      key: LOOK_KEY,
      value: JSON.stringify({ ...INSTANT_TURNS, ...look }),
      guides: GUIDES_SEEN,
    },
  );
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function shownPage(page: Page, number: number): Locator {
  return page
    .getByRole("main")
    .getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

function shownCell(page: Page): Locator {
  return page.locator('[data-turns="0"]');
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

async function pageNumber(page: Page): Promise<number> {
  const said = await page
    .getByRole("slider", { name: "Page" })
    .getAttribute("aria-valuetext");
  return Number(/Page (\d+)/.exec(said ?? "")?.[1]);
}

async function centreOf(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("the control is not on screen");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function cardHeader(page: Page): Locator {
  return page.locator("[data-up-next] [data-slot=card-header]");
}

function hint(page: Page): Locator {
  return page.locator("[data-up-next] section > div > p");
}

async function waitFrames(page: Page, frames: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((done) => {
        let left = count;
        const next = (): void => {
          left -= 1;
          if (left <= 0) {
            done();
            return;
          }
          requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    frames,
  );
}

async function tap(session: CDPSession, at: Point): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

interface StampedTap {
  readonly at: Point;
  readonly fingerAtMs: number;
}

/** Stamps the touch with when the finger moved, which the page reads as the event's time however late it handles it. */
async function tapStamped(
  session: CDPSession,
  { at, fingerAtMs }: StampedTap,
): Promise<void> {
  const timestamp = fingerAtMs / 1000;
  await Promise.all([
    session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [at],
      timestamp,
    }),
    session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
      timestamp,
    }),
  ]);
}

async function doubleTap(session: CDPSession, at: Point): Promise<void> {
  const fingerAtMs = Date.now();
  await Promise.all([
    tapStamped(session, { at, fingerAtMs }),
    tapStamped(session, {
      at,
      fingerAtMs: fingerAtMs + QUICK_DOUBLE_TAP_MS,
    }),
  ]);
}

async function tapEvery(
  session: CDPSession,
  at: Point,
  { taps, gapMs }: { taps: number; gapMs: number },
): Promise<void> {
  const start = Date.now();
  for (let index = 0; index < taps; index += 1) {
    const due = start + index * gapMs - Date.now();
    if (due > 0) {
      await new Promise((ready) => setTimeout(ready, due));
    }
    await tap(session, at);
  }
}

async function holdKey(
  page: Page,
  session: CDPSession,
  key: typeof ARROW_RIGHT | typeof ARROW_LEFT,
): Promise<void> {
  for (let press = 0; press < KEY_REPEATS; press += 1) {
    await session.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      ...key,
      autoRepeat: press > 0,
    });
    await waitFrames(page, FRAMES_PER_KEY_REPEAT);
  }
  await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

async function tapBurst(
  page: Page,
  session: CDPSession,
  at: Point,
): Promise<void> {
  for (let taps = 0; taps < TAP_BURST; taps += 1) {
    await tap(session, at);
    await waitFrames(page, FRAMES_BETWEEN_BURST_TAPS);
  }
}

async function fingerDown(session: CDPSession, at: Point): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at],
  });
}

async function moveFinger(
  session: CDPSession,
  from: Point,
  to: Point,
  afterEachMove: () => Promise<void> = async () => {},
): Promise<void> {
  for (let step = 1; step <= DRAG_STEPS; step += 1) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: from.x + ((to.x - from.x) * step) / DRAG_STEPS,
          y: from.y + ((to.y - from.y) * step) / DRAG_STEPS,
        },
      ],
    });
    await afterEachMove();
  }
}

async function moveFingerAtOnce(session: CDPSession, to: Point): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [to],
  });
}

/** Moves the finger once a frame, as a real one does, since Chromium leaves any scroller short of moves that bunch up in one frame. */
async function panFinger(
  page: Page,
  session: CDPSession,
  { from, to }: { readonly from: Point; readonly to: Point },
): Promise<void> {
  await moveFinger(session, from, to, () => waitFrames(page, 1));
}

function movedBy(from: Point, by: Point): Point {
  return { x: from.x + by.x, y: from.y + by.y };
}

async function liftFinger(session: CDPSession): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function recordUncoveredFrames(
  page: Page,
  { isLoadingCoverDrawn }: { isLoadingCoverDrawn: boolean } = {
    isLoadingCoverDrawn: true,
  },
): Promise<void> {
  await page.evaluate(
    ({ samples, coverCounts }) => {
      window.omnileafGappedFrames = [];
      window.omnileafRecording = true;
      const isPageLoadingShown = (image: HTMLImageElement): boolean =>
        image.parentElement
          ?.querySelector("[data-page-loading]")
          ?.checkVisibility({ visibilityProperty: true }) === true;
      const isDrawn = (image: HTMLImageElement): boolean =>
        (image.complete &&
          image.naturalWidth > 0 &&
          image.checkVisibility({ visibilityProperty: true })) ||
        (coverCounts && isPageLoadingShown(image));
      const record = (): void => {
        if (window.omnileafRecording !== true) {
          return;
        }
        const area = document
          .querySelector("[data-shown-page]")
          ?.getBoundingClientRect();
        if (area !== undefined) {
          const drawn = [
            ...new Set(
              [
                ...document.querySelectorAll<HTMLImageElement>(
                  'main img[alt^="Page "]',
                ),
              ].flatMap((image) => image.parentElement?.parentElement ?? []),
            ),
          ].filter(
            (cell) =>
              cell.checkVisibility({ visibilityProperty: true }) &&
              [...cell.querySelectorAll("img")].every(isDrawn),
          );
          const gaps = Array.from(
            { length: samples },
            (_, step) => area.left + ((step + 0.5) * area.width) / samples,
          ).filter(
            (x) =>
              !drawn.some((cell) => {
                const box = cell.getBoundingClientRect();
                return box.left <= x && x <= box.right;
              }),
          ).length;
          const isPageStateSaid = [
            ...document.querySelectorAll('main [role="status"]'),
          ].some(
            (status) =>
              /^(Loading page|This page couldn’t be shown)/.test(
                status.textContent.trim(),
              ) && status.checkVisibility({ visibilityProperty: true }),
          );
          window.omnileafGappedFrames?.push(isPageStateSaid ? 0 : gaps);
        }
        requestAnimationFrame(record);
      };
      requestAnimationFrame(record);
    },
    { samples: COVER_SAMPLES, coverCounts: isLoadingCoverDrawn },
  );
}

async function stopRecording(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    window.omnileafRecording = false;
    return window.omnileafGappedFrames ?? [];
  });
}

async function recordPagesHeld(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafPagesHeld = { mostDrawn: 0, mostMounted: 0 };
    window.omnileafRecording = true;
    const record = (): void => {
      if (window.omnileafRecording !== true) {
        return;
      }
      const images = [
        ...document.querySelectorAll<HTMLImageElement>(
          'main img[alt^="Page "]',
        ),
      ];
      const cells = new Set(
        images.flatMap((image) => image.parentElement?.parentElement ?? []),
      );
      const drawn = [...cells].filter((cell) =>
        cell.checkVisibility({ visibilityProperty: true }),
      ).length;
      const held = window.omnileafPagesHeld;
      if (held !== undefined) {
        held.mostDrawn = Math.max(held.mostDrawn, drawn);
        held.mostMounted = Math.max(held.mostMounted, images.length);
      }
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
}

async function stopRecordingPagesHeld(page: Page): Promise<PagesHeld> {
  return page.evaluate(() => {
    window.omnileafRecording = false;
    return window.omnileafPagesHeld ?? { mostDrawn: 0, mostMounted: 0 };
  });
}

async function watchPressesAndLifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafPresses = [];
    window.omnileafLifts = [];
    addEventListener(
      "pointerdown",
      (event) => {
        window.omnileafPresses?.push({
          at: event.timeStamp,
          path: location.pathname,
        });
      },
      { capture: true },
    );
    addEventListener(
      "pointerup",
      (event) => {
        window.omnileafLifts?.push(event.timeStamp);
      },
      { capture: true },
    );
  });
}

async function secondPress(
  page: Page,
): Promise<{ afterFirstLiftMs: number; path: string }> {
  return page.evaluate(() => {
    const [firstLift] = window.omnileafLifts ?? [];
    const second = window.omnileafPresses?.[1];
    if (firstLift === undefined || second === undefined) {
      throw new Error("no second press after a first lift");
    }
    return { afterFirstLiftMs: second.at - firstLift, path: second.path };
  });
}

async function waitForTheReaderOf(page: Page, book: string): Promise<void> {
  await page.evaluate(
    (id) =>
      new Promise<void>((arrived) => {
        const check = (): void => {
          if (
            location.pathname.endsWith(`/read/${id}`) &&
            document.querySelector("[data-up-next]") === null
          ) {
            arrived();
            return;
          }
          requestAnimationFrame(check);
        };
        check();
      }),
    book,
  );
}

async function waitPastDoubleTap(page: Page): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise((past) => {
        setTimeout(past, ms);
      }),
    WAIT_PAST_DOUBLE_TAP_MS,
  );
}

async function holdTheClock(page: Page): Promise<void> {
  await page.clock.install();
  await stopTheClock(page, HOLD_AHEAD_MS);
}

async function controlsWereShown(page: Page): Promise<boolean> {
  return page.evaluate(() => window.omnileafControlsShown ?? false);
}

async function slidesRunning(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === "running" &&
            animation.timeline === document.timeline &&
            animation.effect?.getComputedTiming().iterations !== Infinity,
        ).length,
  );
}

async function watchForControls(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafControlsShown = false;
    new MutationObserver(() => {
      if (document.querySelector("[data-reader-resting-count]") === null) {
        window.omnileafControlsShown = true;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

async function hideControls(page: Page, session: CDPSession): Promise<void> {
  await tap(
    session,
    await centreOf(page.getByRole("button", { name: "Hide the controls" })),
  );
  await expect(page.locator("[data-reader-resting-count]")).toBeVisible();
}

/** Returns once the zoomed page is drawn, since Chromium holds a finger that lands sooner to the ways the fitted page could move. */
async function doubleTapToZoom(page: Page, session: CDPSession): Promise<void> {
  const middle = await centreOf(
    page.getByRole("button", { name: "Show the controls" }),
  );
  await doubleTap(session, middle);
  await expect(page.getByText("200%", { exact: false })).toBeVisible();
  await settle(shownCell(page));
  await waitFrames(page, FRAMES_TO_SETTLE);
}

async function pageOffset(page: Page, number: number): Promise<Box> {
  await waitFrames(page, FRAMES_FOR_A_SCROLL);
  const box = await shownPage(page, number).boundingBox();
  if (box === null) {
    throw new Error("the page is not on screen");
  }
  return box;
}

async function pageAreaBox(page: Page): Promise<Box> {
  const box = await page.locator("[data-shown-page]").boundingBox();
  if (box === null) {
    throw new Error("the page area is not on screen");
  }
  return box;
}

interface Burst {
  readonly taps: number;
  readonly gapMs: number;
}

/** Has a page asked for again take its time to arrive, so the reader has pages on screen it cannot draw yet. */
async function servePagesInHeldTime(page: Page, time: HeldTime): Promise<void> {
  const served = new Set<number>();
  await servePages(page, async (_route, index) => {
    if (served.has(index)) {
      await time.after(PAGE_ARRIVAL_MS);
    }
    served.add(index);
  });
}

async function tapInHeldTime(
  page: Page,
  { session, time }: { session: CDPSession; time: HeldTime },
  { at, taps, gapMs, landsOn }: Burst & { at: Point; landsOn: number },
): Promise<void> {
  const step = Math.sign(landsOn - (await pageNumber(page)));
  for (let left = taps - 1; left >= 0; left -= 1) {
    await tap(session, at);
    await expectOnPage(page, landsOn - step * left);
    await time.pass(gapMs);
  }
  await expect
    .poll(async () => {
      await time.pass(SLIDES_OVER_MS);
      return slidesUnderWay(page);
    })
    .toBe(0);
  await expect
    .poll(async () => {
      await time.pass(PAGE_ARRIVAL_MS);
      return pageDrawnAtRest(page);
    })
    .toBe(landsOn);
}

/** Has the pages up to one drawn before the taps, and those after it on their way, so a slide may bring in a page that cannot be drawn yet. */
async function gapsTurningOn(
  page: Page,
  { lastDrawn, ...burst }: Burst & { lastDrawn: number },
): Promise<number[]> {
  const time = new HeldTime(page);
  await page.clock.install();
  await slidesFollowTheClock(page);
  await servePages(page, async (_route, index) => {
    if (index >= lastDrawn) {
      await time.after(LATE_PAGE_ARRIVAL_MS);
    }
  });
  await openBookWith(page, { pageTurn: "slide" });
  await expect(
    page.getByRole("main").locator(`img[alt="Page ${String(lastDrawn)}"]`),
  ).not.toHaveClass(/invisible/, { timeout: 15_000 });
  const session = await page.context().newCDPSession(page);
  const next = await centreOf(page.getByRole("button", { name: "Next page" }));
  await stopTheClock(page, HOLD_AHEAD_MS);
  await recordUncoveredFrames(page);

  await tapInHeldTime(
    page,
    { session, time },
    { at: next, landsOn: 14 + burst.taps, ...burst },
  );
  return stopRecording(page);
}

test(
  "keeps the screen covered by drawn pages through four quick taps on a slow phone",
  { tag: "@native" },
  async ({ page }) => {
    const gapped = await gapsTurningOn(page, {
      taps: QUICK_TAPS,
      gapMs: TAP_GAP_MS,
      lastDrawn: 17,
    });

    expect(gapped.length).toBeGreaterThan(0);
    expect(gapped.filter((gaps) => gaps > 0)).toEqual([]);
  },
);

for (const gapMs of [TAP_BURST_GAP_MS, EVEN_TAP_GAP_MS]) {
  test(
    `covers the page area with a page or its loading state through a burst of taps ${String(gapMs)} ms apart onto pages still on their way`,
    { tag: "@native" },
    async ({ page }) => {
      const gapped = await gapsTurningOn(page, {
        taps: TAP_BURST,
        gapMs,
        lastDrawn: 15,
      });

      expect(gapped.length).toBeGreaterThan(0);
      expect(gapped.filter((gaps) => gaps > 0)).toEqual([]);
    },
  );
}

interface FastTaps {
  readonly way: string;
  readonly button: string;
  readonly landsOn: number;
  readonly isHeldBack: (index: number) => boolean;
  readonly fails: (index: number) => boolean;
  readonly opens: (page: Page, look: object) => Promise<void>;
}

const FAST_TAPS = 6;
const FAST_TAP_GAP_MS = 150;
const NO_PAGE_FAILS = (): boolean => false;

function opensWithPageDecoded(
  number: number,
): (page: Page, look: object) => Promise<void> {
  return async (page, look) => {
    await openBookWith(page, look);
    await expect(
      page.getByRole("main").locator(`img[alt="Page ${String(number)}"]`),
    ).not.toHaveClass(/invisible/);
  };
}

const FAST_TAPS_BACK: FastTaps = {
  way: "back",
  button: "Previous page",
  landsOn: 14 - FAST_TAPS,
  isHeldBack: (index) => index < 12,
  fails: NO_PAGE_FAILS,
  opens: opensWithPageDecoded(13),
};
const FAST_TAPS_FORWARD: FastTaps = {
  way: "forward",
  button: "Next page",
  landsOn: 14 + FAST_TAPS,
  isHeldBack: (index) => index > 16,
  fails: NO_PAGE_FAILS,
  opens: opensWithPageDecoded(17),
};
const FAST_TAPS_EACH_WAY = [FAST_TAPS_BACK, FAST_TAPS_FORWARD] as const;
const FAST_TAPS_BEFORE_ANY_PAGE: FastTaps = {
  ...FAST_TAPS_FORWARD,
  way: "forward before the first page is drawn",
  isHeldBack: () => true,
  opens: async (page, look) => {
    await openBookOnItsWay(page, look);
    await expect(page.getByText(LOADING_A_PAGE)).toBeVisible();
  },
};
const FAST_TAPS_TABLE: readonly FastTaps[] = [
  ...FAST_TAPS_EACH_WAY,
  {
    ...FAST_TAPS_BACK,
    way: "back across a page that fails",
    fails: (index) => index === 12,
    opens: openBookWith,
  },
  FAST_TAPS_BEFORE_ANY_PAGE,
];

async function servePagesHeldBack(
  page: Page,
  isHeldBack: (index: number) => boolean,
  fails: (index: number) => boolean = NO_PAGE_FAILS,
): Promise<() => void> {
  const arrival = Promise.withResolvers<undefined>();
  await servePages(page, async (_route, index) => {
    if (isHeldBack(index)) {
      await arrival.promise;
    }
  });
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    const index = pageIndexOf(route.request().url());
    await (index !== undefined && fails(index)
      ? route.abort()
      : route.fallback());
  });
  return () => {
    arrival.resolve(undefined);
  };
}

for (const {
  way,
  button,
  landsOn,
  isHeldBack,
  fails,
  opens,
} of FAST_TAPS_TABLE) {
  test(
    `never leaves the page area empty through fast instant taps ${way} onto pages still on their way`,
    { tag: "@native" },
    async ({ page }) => {
      const letPagesArrive = await servePagesHeldBack(page, isHeldBack, fails);
      await opens(page, {});
      const session = await page.context().newCDPSession(page);
      const tapZone = await centreOf(
        page.getByRole("button", { name: button }),
      );
      await session.send("Emulation.setCPUThrottlingRate", {
        rate: CPU_SLOWDOWN,
      });
      await recordUncoveredFrames(page, { isLoadingCoverDrawn: false });

      await tapEvery(session, tapZone, {
        taps: FAST_TAPS,
        gapMs: FAST_TAP_GAP_MS,
      });
      await expectOnPage(page, landsOn);
      await waitFrames(page, FRAMES_TO_SETTLE);
      letPagesArrive();
      await expect.poll(() => pageDrawnAtRest(page)).toBe(landsOn);
      const gapped = await stopRecording(page);
      await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });

      expect(gapped.length).toBeGreaterThan(0);
      expect(gapped.filter((gaps) => gaps > 0)).toEqual([]);
    },
  );
}

/** Counts the frames that show neither a drawn page nor what the reader says of a page it waits for. */
async function recordEmptyFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frames: number[] = [];
    window.omnileafGappedFrames = frames;
    window.omnileafRecording = true;
    const record = (): void => {
      if (window.omnileafRecording !== true) {
        return;
      }
      const area = document
        .querySelector("[data-shown-page]")
        ?.getBoundingClientRect();
      if (area !== undefined) {
        const isInView = (element: Element): boolean => {
          const box = element.getBoundingClientRect();
          return (
            element.checkVisibility({ visibilityProperty: true }) &&
            box.right > area.left &&
            box.left < area.right
          );
        };
        const isPageInView = [
          ...document.querySelectorAll<HTMLImageElement>(
            'main img[alt^="Page "]',
          ),
        ].some(
          (image) =>
            image.complete && image.naturalWidth > 0 && isInView(image),
        );
        const isWaitSaid = [
          ...document.querySelectorAll("main p, main h2, main h3"),
        ].some(
          (words) =>
            /^(Loading page|This page couldn’t be shown)/.test(
              words.textContent.trim(),
            ) && isInView(words),
        );
        frames.push(isPageInView || isWaitSaid ? 0 : 1);
      }
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
}

for (const { way, button, landsOn, isHeldBack, fails, opens } of [
  ...FAST_TAPS_EACH_WAY,
  FAST_TAPS_BEFORE_ANY_PAGE,
]) {
  test(
    `never leaves the page area empty through fast sliding taps ${way} onto pages still on their way`,
    { tag: "@native" },
    async ({ page }) => {
      const letPagesArrive = await servePagesHeldBack(page, isHeldBack, fails);
      await opens(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      const tapZone = await centreOf(
        page.getByRole("button", { name: button }),
      );
      await recordEmptyFrames(page);

      await tapEvery(session, tapZone, {
        taps: FAST_TAPS,
        gapMs: FAST_TAP_GAP_MS,
      });
      await expectOnPage(page, landsOn);
      await waitFrames(page, FRAMES_TO_SETTLE);
      letPagesArrive();
      await expect.poll(() => pageDrawnAtRest(page)).toBe(landsOn);
      const empty = await stopRecording(page);

      expect(empty.length).toBeGreaterThan(0);
      expect(empty.filter((frame) => frame > 0)).toEqual([]);
    },
  );
}

async function barePagesTurningBack(
  page: Page,
  bursts: readonly Burst[],
): Promise<string[]> {
  const time = new HeldTime(page);
  await page.clock.install();
  await slidesFollowTheClock(page);
  await servePagesInHeldTime(page, time);
  await openBookWith(page, { pageTurn: "slide" });
  await expect(
    page.getByRole("main").locator('img[alt="Page 17"]'),
  ).not.toHaveClass(/invisible/, { timeout: 15_000 });
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.setCacheDisabled", { cacheDisabled: true });
  const next = await centreOf(page.getByRole("button", { name: "Next page" }));
  const previous = await centreOf(
    page.getByRole("button", { name: "Previous page" }),
  );
  await stopTheClock(page, HOLD_AHEAD_MS);
  let shown = 14 + PAGES_READ_ON;
  await tapInHeldTime(
    page,
    { session, time },
    { at: next, taps: PAGES_READ_ON, gapMs: EVEN_TAP_GAP_MS, landsOn: shown },
  );
  await recordBarePages(page);

  for (const burst of bursts) {
    shown -= burst.taps;
    await tapInHeldTime(
      page,
      { session, time },
      { at: previous, landsOn: shown, ...burst },
    );
  }
  return stopRecordingBarePages(page);
}

test(
  "paints each page placed on screen or its loading state through taps back at an even pace",
  { tag: "@native" },
  async ({ page }) => {
    const bursts = [{ taps: PAGES_READ_ON, gapMs: EVEN_TAP_GAP_MS }];

    const bare = await barePagesTurningBack(page, bursts);

    expect(bare).toEqual([]);
  },
);

test(
  "paints each page placed on screen or its loading state through a burst of taps back that cuts",
  { tag: "@native" },
  async ({ page }) => {
    const bursts = [{ taps: PAGES_READ_ON, gapMs: TAP_BURST_GAP_MS }];

    const bare = await barePagesTurningBack(page, bursts);

    expect(bare).toEqual([]);
  },
);

test(
  "paints each page placed on screen or its loading state when a slide back is caught mid-way",
  { tag: "@native" },
  async ({ page }) => {
    const bursts = Array.from({ length: MIDWAY_CATCHES }, () => ({
      taps: 2,
      gapMs: MIDWAY_TAP_GAP_MS,
    }));

    const bare = await barePagesTurningBack(page, bursts);

    expect(bare).toEqual([]);
  },
);

test(
  "keeps the pages read ahead through taps back and forth",
  { tag: "@native" },
  async ({ page }) => {
    await serveLargePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    await expect(
      page.getByRole("main").locator('img[alt="Page 17"]'),
    ).not.toHaveClass(/invisible/, { timeout: 15_000 });
    const session = await page.context().newCDPSession(page);
    const next = await centreOf(
      page.getByRole("button", { name: "Next page" }),
    );
    const previous = await centreOf(
      page.getByRole("button", { name: "Previous page" }),
    );
    await holdPages(page, READ_AHEAD);

    for (let turn = 0; turn < ALTERNATING_TAPS; turn += 1) {
      const isForward = turn % 2 === 0;
      await tap(session, isForward ? next : previous);
      await expectOnPage(page, isForward ? 15 : 14);
      await expect.poll(() => slidesRunning(page)).toBe(0);
      await waitFrames(page, FRAMES_TO_SETTLE);
    }

    expect(await pagesStillHeld(page)).toEqual(
      READ_AHEAD.map((number) => `Page ${String(number)}`),
    );
  },
);

test(
  "zooms on a pen's double tap without showing the controls first",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await watchForControls(page);
    const middle = await centreOf(
      page.getByRole("button", { name: "Show the controls" }),
    );
    await holdTheClock(page);

    for (const clickCount of [1, 2]) {
      for (const type of ["mousePressed", "mouseReleased"] as const) {
        await session.send("Input.dispatchMouseEvent", {
          type,
          ...middle,
          button: "left",
          clickCount,
          pointerType: "pen",
        });
      }
    }
    await expect(page.getByText("200%", { exact: false })).toBeVisible();
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    expect(await controlsWereShown(page)).toBe(false);
  },
);

interface ScriptedTap {
  readonly pointerType: string;
  readonly tapsInARow?: 1 | 2;
  readonly fingerAt?: number;
}

async function tapTheMiddleAs(
  page: Page,
  { pointerType, tapsInARow = 1, fingerAt }: ScriptedTap,
): Promise<number> {
  return page.evaluate(
    ({ type, detail, stamp }) => {
      const middle = [
        ...document.querySelectorAll<HTMLElement>("[data-tap-zones] button"),
      ].find((zone) =>
        /the controls$/.test(zone.getAttribute("aria-label") ?? ""),
      );
      if (middle === undefined) {
        throw new Error("the middle of the page is not on screen");
      }
      const fingerTime = stamp ?? performance.now();
      const box = middle.getBoundingClientRect();
      const at = {
        clientX: box.x + box.width / 2,
        clientY: box.y + box.height / 2,
        bubbles: true,
        cancelable: true,
        composed: true,
      };
      const send = (event: Event): void => {
        Object.defineProperty(event, "timeStamp", { value: fingerTime });
        middle.dispatchEvent(event);
      };
      const pointer = {
        ...at,
        pointerType: type,
        pointerId: 1,
        isPrimary: true,
      };
      const touch = { bubbles: true, cancelable: true, composed: true };
      const isTouch = type !== "mouse";
      send(new PointerEvent("pointerdown", pointer));
      if (isTouch) {
        send(new TouchEvent("touchstart", touch));
      }
      send(new PointerEvent("pointerup", pointer));
      if (isTouch) {
        send(new TouchEvent("touchend", touch));
      }
      send(new MouseEvent("click", { ...at, detail }));
      if (detail === 2) {
        send(new MouseEvent("dblclick", { ...at, detail }));
      }
      return fingerTime;
    },
    { type: pointerType, detail: tapsInARow, stamp: fingerAt },
  );
}

async function areControlsShown(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.querySelector("[data-reader-resting-count]") === null,
  );
}

async function waitInPage(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    (wait) =>
      new Promise((done) => {
        setTimeout(done, wait);
      }),
    ms,
  );
}

const DEVICE_DOUBLE_TAPS = [
  ...DOUBLE_TAP_GAPS_MS.map((gapAfterLiftMs) => ({
    pointerType: "",
    gapAfterLiftMs,
  })),
  { pointerType: "touch", gapAfterLiftMs: LATE_SECOND_TAP_MS },
];

for (const { pointerType, gapAfterLiftMs } of DEVICE_DOUBLE_TAPS) {
  test(
    `zooms on a double tap of type "${pointerType}" ${String(gapAfterLiftMs)} ms apart without showing the controls`,
    { tag: "@native" },
    async ({ page }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      await watchForControls(page);
      await holdTheClock(page);

      await tapTheMiddleAs(page, { pointerType });
      await page.clock.runFor(gapAfterLiftMs);
      await tapTheMiddleAs(page, { pointerType, tapsInARow: 2 });
      await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

      await expect(page.getByText("200%", { exact: false })).toBeVisible();
      expect(await controlsWereShown(page)).toBe(false);
    },
  );
}

for (const gapMs of DOUBLE_TAP_GAPS_MS) {
  test(
    `zooms on a real double tap ${String(gapMs)} ms apart without showing the controls`,
    { tag: "@native" },
    async ({ page }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      await watchForControls(page);
      const middle = await centreOf(
        page.getByRole("button", { name: "Show the controls" }),
      );
      await holdTheClock(page);

      await tap(session, middle);
      await page.clock.runFor(gapMs);
      await tap(session, middle);
      await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

      await expect(page.getByText("200%", { exact: false })).toBeVisible();
      expect(await controlsWereShown(page)).toBe(false);
    },
  );
}

test(
  "zooms on a double tap whose second tap a busy page hands over after its overdue timers",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await watchForControls(page);
    await holdTheClock(page);

    const firstAt = await tapTheMiddleAs(page, { pointerType: "touch" });
    await page.clock.fastForward(BUSY_MS);
    await page.clock.runFor(TOUCH_HANDOVER_MS);
    await tapTheMiddleAs(page, {
      pointerType: "touch",
      tapsInARow: 2,
      fingerAt: firstAt + TAPS_APART_MS,
    });
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    await expect(page.getByText("200%", { exact: false })).toBeVisible();
    expect(await controlsWereShown(page)).toBe(false);
  },
);

test(
  "zooms on a double tap when a busy page takes the first tap's click long after its lift",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await watchForControls(page);
    const middle = page.getByRole("button", { name: "Show the controls" });
    const { x: clientX, y: clientY } = await centreOf(middle);
    const finger = {
      clientX,
      clientY,
      pointerType: "touch",
      pointerId: 1,
      isPrimary: true,
    };
    await holdTheClock(page);

    const firstAt = await page.evaluate(() => performance.now());
    await middle.dispatchEvent("pointerdown", finger);
    await middle.dispatchEvent("pointerup", finger);
    await page.clock.fastForward(BUSY_MS);
    await middle.dispatchEvent("click", { clientX, clientY, detail: 1 });
    await page.clock.runFor(TOUCH_HANDOVER_MS);
    await tapTheMiddleAs(page, {
      pointerType: "touch",
      tapsInARow: 2,
      fingerAt: firstAt + TAPS_APART_MS,
    });
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    await expect(page.getByText("200%", { exact: false })).toBeVisible();
    expect(await controlsWereShown(page)).toBe(false);
  },
);

test(
  "shows the controls after a single tap on a page that was busy past the double tap's window",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await holdTheClock(page);

    await tapTheMiddleAs(page, { pointerType: "touch" });
    await page.clock.fastForward(BUSY_MS);
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    expect(await areControlsShown(page)).toBe(true);
  },
);

test(
  "takes a second tap after the double tap's window as a tap of its own",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await holdTheClock(page);

    await tapTheMiddleAs(page, { pointerType: "" });
    await page.clock.runFor(JUST_PAST_THE_WINDOW_MS);
    const afterTheFirst = await areControlsShown(page);
    await tapTheMiddleAs(page, { pointerType: "" });
    await page.clock.runFor(JUST_PAST_THE_WINDOW_MS);

    expect(afterTheFirst).toBe(true);
    expect(await areControlsShown(page)).toBe(false);
    await expect(page.getByText("200%", { exact: false })).toBeHidden();
  },
);

test(
  "waits out the double tap's window before a tap of no named type shows the controls",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await holdTheClock(page);

    await tapTheMiddleAs(page, { pointerType: "" });
    await page.clock.runFor(JUST_BEFORE_THE_WINDOW_ENDS_MS);
    const early = await areControlsShown(page);
    await page.clock.runFor(
      JUST_PAST_THE_WINDOW_MS - JUST_BEFORE_THE_WINDOW_ENDS_MS,
    );

    expect(early).toBe(false);
    expect(await areControlsShown(page)).toBe(true);
  },
);

test(
  "shows the controls at once for a mouse click and for Enter on the middle of the page",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);

    await tapTheMiddleAs(page, { pointerType: "mouse" });
    const afterTheClick = await areControlsShown(page);
    await page.getByRole("button", { name: "Hide the controls" }).focus();
    await page.keyboard.press("Enter");
    const afterEnter = await areControlsShown(page);

    expect(afterTheClick).toBe(true);
    expect(afterEnter).toBe(false);
  },
);

test(
  "zooms on a double tap without showing the controls first",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await watchForControls(page);

    await doubleTapToZoom(page, session);
    await waitPastDoubleTap(page);

    expect(await controlsWereShown(page)).toBe(false);
  },
);

test(
  "drops a tap waiting on the middle once a turn follows it",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await watchForControls(page);
    const middle = await centreOf(
      page.getByRole("button", { name: "Show the controls" }),
    );
    const next = await centreOf(
      page.getByRole("button", { name: "Next page" }),
    );
    await holdTheClock(page);

    await tap(session, middle);
    await tap(session, next);
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    expect(await controlsWereShown(page)).toBe(false);
    await expectOnPage(page, 15);
  },
);

test(
  "drops a tap waiting on the middle once a drag starts",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    await watchForControls(page);
    const middle = await centreOf(
      page.getByRole("button", { name: "Show the controls" }),
    );
    await holdTheClock(page);

    const dragStart = movedBy(middle, AWAY_FROM_THE_TAP);
    await tap(session, middle);
    await fingerDown(session, dragStart);
    await moveFinger(
      session,
      dragStart,
      movedBy(dragStart, { x: SHORT_DRAG_PX, y: 0 }),
    );
    await liftFinger(session);
    await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);

    expect(await controlsWereShown(page)).toBe(false);
    await expectOnPage(page, 14);
  },
);

test.describe("a long book", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => readerBook(OPENING, LONG_BOOK_PAGES),
    },
  });

  async function expectPagesKeptUp(
    page: Page,
    turn: (session: CDPSession) => Promise<void>,
  ): Promise<void> {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await recordPagesHeld(page);

    await turn(session);
    await expect.poll(() => slidesRunning(page)).toBe(0);
    await waitFrames(page, FRAMES_TO_SETTLE);
    const held = await stopRecordingPagesHeld(page);

    expect(held.mostDrawn).toBeLessThanOrEqual(MOST_CELLS_DRAWN);
    expect(held.mostMounted).toBeLessThanOrEqual(MOST_PAGES_HELD);
    expect(await pageNumber(page)).toBeGreaterThan(14);
    const number = await pageNumber(page);
    await expect.poll(() => pageDrawnAtRest(page)).toBe(number);
  }

  test("keeps at most three pages drawn, and the page drawn on its number, while a key is held", async ({
    page,
  }) => {
    await expectPagesKeptUp(page, (session) =>
      holdKey(page, session, ARROW_RIGHT),
    );
  });

  const MOUNTED_EACH_LAYOUT = [
    { layout: "one", mostMounted: MOST_PAGES_HELD },
    { layout: "two", mostMounted: MOST_PAIR_PAGES_HELD },
  ] as const;
  for (const { layout, mostMounted } of MOUNTED_EACH_LAYOUT) {
    for (const { way, button, isHeldBack } of FAST_TAPS_EACH_WAY) {
      test(`keeps at most ${String(MOST_CELLS_DRAWN)} cells drawn and ${String(mostMounted)} pages mounted through fast instant taps ${way} onto pages on their way, ${layout} at a time`, async ({
        page,
      }) => {
        const letPagesArrive = await servePagesHeldBack(page, isHeldBack);
        await openBookWith(page, { layout });
        const session = await page.context().newCDPSession(page);
        const tapZone = await centreOf(
          page.getByRole("button", { name: button }),
        );
        await recordPagesHeld(page);

        await tapEvery(session, tapZone, {
          taps: FAST_TAPS,
          gapMs: FAST_TAP_GAP_MS,
        });
        await waitFrames(page, FRAMES_TO_SETTLE);
        letPagesArrive();
        const number = await pageNumber(page);
        await expect
          .poll(() => pageDrawnAtRest(page))
          .toBeGreaterThanOrEqual(number);
        const held = await stopRecordingPagesHeld(page);

        expect(number).not.toBe(14);
        expect(held.mostDrawn).toBeLessThanOrEqual(MOST_CELLS_DRAWN);
        expect(held.mostMounted).toBeLessThanOrEqual(mostMounted);
      });
    }
  }

  test("keeps at most three pages drawn, and the page drawn on its number, through a burst of taps", async ({
    page,
  }) => {
    await expectPagesKeptUp(page, async (session) => {
      const next = await centreOf(
        page.getByRole("button", { name: "Next page" }),
      );
      await tapBurst(page, session, next);
    });
  });
});

/** A page let go past its edge eases back before it rests. */
function pageAtRest(page: Page): Promise<void> {
  return settle(page.locator("[data-reader-preview]"));
}

async function expectZoomedPagePans(page: Page): Promise<void> {
  await servePages(page);
  await openBookWith(page, { pageTurn: "slide" });
  const session = await page.context().newCDPSession(page);
  await hideControls(page, session);
  await doubleTapToZoom(page, session);
  const middle = await centreOf(page.locator("[data-shown-page]"));
  const pan = { x: PAN_ACROSS_PX, y: PAN_DOWN_PX };
  const halfway = movedBy(middle, { x: pan.x / 2, y: pan.y / 2 });
  await fingerDown(session, middle);
  await panFinger(page, session, { from: middle, to: halfway });
  const before = await pageOffset(page, 14);

  await panFinger(page, session, {
    from: halfway,
    to: movedBy(middle, pan),
  });
  const panned = await pageOffset(page, 14);
  await liftFinger(session);
  await fingerDown(session, middle);
  await moveFinger(
    session,
    middle,
    movedBy(middle, { x: PAN_PAST_EDGE_PX, y: PAN_PAST_EDGE_PX }),
  );
  await liftFinger(session);
  await pageAtRest(page);
  const clamped = await pageOffset(page, 14);
  await fingerDown(session, middle);
  await moveFinger(
    session,
    middle,
    movedBy(middle, { x: -PAN_PAST_EDGE_PX, y: -PAN_PAST_EDGE_PX }),
  );
  await liftFinger(session);
  await pageAtRest(page);
  const farEdge = await pageOffset(page, 14);

  expect(Math.abs(panned.x - (before.x + pan.x / 2))).toBeLessThan(CLOSE_PX);
  expect(Math.abs(panned.y - (before.y + pan.y / 2))).toBeLessThan(CLOSE_PX);
  const area = await pageAreaBox(page);
  expect(Math.abs(clamped.x - area.x)).toBeLessThan(CLOSE_PX);
  expect(Math.abs(clamped.y - area.y)).toBeLessThan(CLOSE_PX);
  expect(
    Math.abs(farEdge.x + farEdge.width - (area.x + area.width)),
  ).toBeLessThan(CLOSE_PX);
  expect(
    Math.abs(farEdge.y + farEdge.height - (area.y + area.height)),
  ).toBeLessThan(CLOSE_PX);
  await expectOnPage(page, 14);
}

test(
  "pans a page zoomed by a double tap both ways under the finger, stopping at its edges, without turning it",
  { tag: "@native" },
  async ({ page }) => {
    await expectZoomedPagePans(page);
  },
);

/** Chromium can take a tap's rule only once its finger has lifted, and then holds the next finger to it too, so a page that fits has to allow every way a zoomed one pans, and leaves two fingers to the reader wherever a script cannot undo the browser's own pinch. */
const RULES_OF_A_PAGE_THAT_FITS = [
  ["android", "pan-x pan-y"],
  ["windows", "pan-x pan-y"],
  ["ios", "pan-y pinch-zoom"],
] as const;

for (const [platform, rule] of RULES_OF_A_PAGE_THAT_FITS) {
  test.describe(`a page that fits on ${platform}`, () => {
    test.use({ platform });

    test(`holds a finger to ${rule}`, async ({ page }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });

      await expect(page.locator("[data-tap-zones]")).toHaveCSS(
        "touch-action",
        rule,
      );
    });
  });
}

/** Holds the page busy from the second press, or the second click, until the returned call lets it go, on a request it waits for, so it uses no processor time. */
async function holdBusyFromTheSecond(
  page: Page,
  kind: "pointerdown" | "click",
): Promise<{ isBusy: Promise<undefined>; letGo: () => void }> {
  const busy = Promise.withResolvers<undefined>();
  const held = Promise.withResolvers<undefined>();
  const request = `${BUSY_REQUEST}-${kind}`;
  await page.route(`**${request}`, async (route) => {
    busy.resolve(undefined);
    await held.promise;
    await route.fulfill({ body: "" });
  });
  await page.evaluate(
    ({ kind, url }) => {
      let events = 0;
      addEventListener(
        kind,
        () => {
          events += 1;
          if (events === 2) {
            const request = new XMLHttpRequest();
            request.open("GET", url, false);
            request.send();
          }
        },
        { capture: true },
      );
    },
    { kind, url: request },
  );
  return {
    isBusy: busy.promise,
    letGo: () => {
      held.resolve(undefined);
    },
  };
}

/** Chromium handles the commands of a session in turn, so an answer to one it needs no page for says it has the touches sent before, though a busy page hasn't. */
async function hasTakenEveryTouch(session: CDPSession): Promise<void> {
  await session.send("Page.getNavigationHistory");
}

interface EarlyFinger {
  readonly landsAfterMs: number;
  readonly gesture: (from: Point) => Promise<void>[];
}

/** Double taps the middle of a page that is then busy, and lets the page go once the finger has made its gesture. */
async function doubleTapThenLandEarly(
  page: Page,
  session: CDPSession,
  { landsAfterMs, gesture }: EarlyFinger,
): Promise<Point> {
  const middle = await centreOf(
    page.getByRole("button", { name: "Show the controls" }),
  );
  const { isBusy, letGo } = await holdBusyFromTheSecond(page, "pointerdown");
  await tap(session, middle);
  const pressed = fingerDown(session, middle);
  await isBusy;
  const lifted = liftFinger(session);
  await new Promise((landed) => setTimeout(landed, landsAfterMs));
  const moves = gesture(middle);
  await hasTakenEveryTouch(session);
  letGo();
  await Promise.all([pressed, lifted, ...moves]);
  return middle;
}

/** Double taps the page in, and returns its zoom level once a tap no longer counts as one more of the same. */
async function zoomIn(page: Page, session: CDPSession): Promise<Locator> {
  await doubleTap(
    session,
    await centreOf(page.getByRole("button", { name: "Show the controls" })),
  );
  const zoomLevel = page.getByText("200%", { exact: false });
  await expect(zoomLevel).toBeVisible();
  await settle(shownCell(page));
  await waitPastDoubleTap(page);
  return zoomLevel;
}

test(
  "turns the page for a swipe right after a double tap has zoomed it back out",
  { tag: "@native" },
  async ({ page }) => {
    await servePages(page);
    await openBookWith(page, { pageTurn: "slide" });
    const session = await page.context().newCDPSession(page);
    await hideControls(page, session);
    const zoomLevel = await zoomIn(page, session);
    const middle = await centreOf(
      page.getByRole("button", { name: "Show the controls" }),
    );

    await doubleTap(session, middle);
    await expect(zoomLevel).toBeHidden();
    await fingerDown(session, middle);
    await moveFingerAtOnce(session, movedBy(middle, { x: FLICK_PX, y: 0 }));
    await liftFinger(session);

    await expectOnPage(page, 15);
  },
);

for (const landing of ["before", "during"] as const) {
  test(
    `stays on the page it zooms back out when a flick lands ${landing} the click of the second tap and ends after it`,
    { tag: "@native" },
    async ({ page }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      const zoomLevel = await zoomIn(page, session);
      const middle = await centreOf(
        page.getByRole("button", { name: "Show the controls" }),
      );
      const press = await holdBusyFromTheSecond(page, "pointerdown");
      const click = await holdBusyFromTheSecond(page, "click");
      await tap(session, middle);
      const touches = [fingerDown(session, middle), liftFinger(session)];
      await press.isBusy;
      if (landing === "before") {
        touches.push(fingerDown(session, middle));
        await hasTakenEveryTouch(session);
        press.letGo();
        await click.isBusy;
      } else {
        press.letGo();
        await click.isBusy;
        touches.push(fingerDown(session, middle));
      }
      touches.push(
        moveFingerAtOnce(session, movedBy(middle, { x: FLICK_PX, y: 0 })),
        liftFinger(session),
      );
      await hasTakenEveryTouch(session);
      click.letGo();
      await Promise.all(touches);
      await waitPastDoubleTap(page);

      await expect(zoomLevel).toBeHidden();
      await expectOnPage(page, 14);
    },
  );
}

test.describe(
  "a finger back on the page before a busy page has zoomed it",
  { tag: "@native" },
  () => {
    for (const landsAfterMs of EARLY_LANDINGS_MS) {
      test(`keeps the zoom when the finger lands ${String(landsAfterMs)} ms after the double tap`, async ({
        page,
      }) => {
        await servePages(page);
        await openBookWith(page, { pageTurn: "slide" });
        const session = await page.context().newCDPSession(page);
        await hideControls(page, session);

        await doubleTapThenLandEarly(page, session, {
          landsAfterMs,
          gesture: (at) => [fingerDown(session, at)],
        });
        await waitPastDoubleTap(page);
        await liftFinger(session);

        await expect(page.getByText("200%", { exact: false })).toBeVisible();
      });

      test(`keeps the zoom and the page through a flick ${String(landsAfterMs)} ms after the double tap`, async ({
        page,
      }) => {
        await servePages(page);
        await openBookWith(page, { pageTurn: "slide" });
        const session = await page.context().newCDPSession(page);
        await hideControls(page, session);

        await doubleTapThenLandEarly(page, session, {
          landsAfterMs,
          gesture: (from) => [
            fingerDown(session, from),
            moveFingerAtOnce(session, movedBy(from, { x: FLICK_PX, y: 0 })),
            liftFinger(session),
          ],
        });
        await waitPastDoubleTap(page);

        await expect(page.getByText("200%", { exact: false })).toBeVisible();
        await expectOnPage(page, 14);
      });

      test(`zooms back out though a flick lands ${String(landsAfterMs)} ms after the double tap`, async ({
        page,
      }) => {
        await servePages(page);
        await openBookWith(page, { pageTurn: "slide" });
        const session = await page.context().newCDPSession(page);
        await hideControls(page, session);
        const fitted = await pageOffset(page, 14);
        const zoomLevel = await zoomIn(page, session);

        await doubleTapThenLandEarly(page, session, {
          landsAfterMs,
          gesture: (from) => [
            fingerDown(session, from),
            moveFingerAtOnce(session, movedBy(from, { x: FLICK_PX, y: 0 })),
            liftFinger(session),
          ],
        });
        await waitPastDoubleTap(page);

        await expect(zoomLevel).toBeHidden();
        await expectOnPage(page, 14);
        await settle(shownCell(page));
        expect(await pageOffset(page, 14)).toEqual(fitted);
      });

      test(`pans the zoomed page both ways under a finger that landed ${String(landsAfterMs)} ms after the double tap`, async ({
        page,
      }) => {
        await servePages(page);
        await openBookWith(page, { pageTurn: "slide" });
        const session = await page.context().newCDPSession(page);
        await hideControls(page, session);
        const pan = { x: PAN_ACROSS_PX, y: PAN_DOWN_PX };
        const halfway = { x: pan.x / 2, y: pan.y / 2 };

        const from = await doubleTapThenLandEarly(page, session, {
          landsAfterMs,
          gesture: (at) => [fingerDown(session, at)],
        });
        await expect(page.getByText("200%", { exact: false })).toBeVisible();
        await settle(shownCell(page));
        await waitFrames(page, FRAMES_TO_SETTLE);
        const zoomed = await pageOffset(page, 14);
        await panFinger(page, session, { from, to: movedBy(from, halfway) });
        const before = await pageOffset(page, 14);
        await panFinger(page, session, {
          from: movedBy(from, halfway),
          to: movedBy(from, pan),
        });
        const panned = await pageOffset(page, 14);
        await liftFinger(session);

        expect(Math.abs(before.x - zoomed.x - halfway.x)).toBeLessThan(
          FINGER_SLOP_PX,
        );
        expect(Math.abs(before.y - zoomed.y - halfway.y)).toBeLessThan(
          FINGER_SLOP_PX,
        );
        expect(Math.abs(panned.x - before.x - halfway.x)).toBeLessThan(
          CLOSE_PX,
        );
        expect(Math.abs(panned.y - before.y - halfway.y)).toBeLessThan(
          CLOSE_PX,
        );
        await expectOnPage(page, 14);
      });
    }

    test("follows two fingers that land to pinch, and keeps the page", async ({
      page,
    }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      const touch = async (
        type: "touchStart" | "touchMove" | "touchEnd",
        touchPoints: (Point & { id: number })[],
      ): Promise<void> => {
        await session.send("Input.dispatchTouchEvent", { type, touchPoints });
      };

      const middle = await doubleTapThenLandEarly(page, session, {
        landsAfterMs: BETWEEN_FLICKS_MS,
        gesture: (at) => [
          touch("touchStart", [{ id: 0, ...at }]),
          touch("touchStart", [
            { id: 0, ...at },
            { id: 1, ...movedBy(at, SECOND_FINGER_AWAY) },
          ]),
        ],
      });
      const opened = (by: number) => [
        { id: 0, ...movedBy(middle, { x: -by, y: 0 }) },
        {
          id: 1,
          ...movedBy(middle, {
            x: SECOND_FINGER_AWAY.x + by,
            y: SECOND_FINGER_AWAY.y,
          }),
        },
      ];
      for (const by of OPENED_PX) {
        await touch("touchMove", opened(by));
      }
      await touch("touchEnd", opened(50).slice(1));
      await touch("touchEnd", []);
      await waitPastDoubleTap(page);

      await expect(page.getByText(/^(?:1[2-9]|[2-5]\d)\d%/u)).toBeVisible();
      await expectOnPage(page, 14);
    });

    test("keeps the zoom and the page through two quick flicks", async ({
      page,
    }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      const flick = (from: Point): Promise<void>[] => [
        fingerDown(session, from),
        moveFingerAtOnce(session, movedBy(from, { x: FLICK_PX, y: 0 })),
        liftFinger(session),
      ];

      await doubleTapThenLandEarly(page, session, {
        landsAfterMs: BETWEEN_FLICKS_MS,
        gesture: (from) => [...flick(from), ...flick(from)],
      });
      await waitPastDoubleTap(page);

      await expect(page.getByText("200%", { exact: false })).toBeVisible();
      await expectOnPage(page, 14);
    });

    test("zooms on the point tapped, however soon the finger is back", async ({
      page,
    }) => {
      await servePages(page);
      await openBookWith(page, { pageTurn: "slide" });
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      const middle = await centreOf(
        page.getByRole("button", { name: "Show the controls" }),
      );
      const fitted = await pageOffset(page, 14);
      await holdTheClock(page);

      await doubleTap(session, middle);
      await expect(page.getByText("200%", { exact: false })).toBeVisible();
      await fingerDown(session, middle);
      await page.clock.runFor(WAIT_PAST_DOUBLE_TAP_MS);
      await page.clock.resume();
      await settle(shownCell(page));
      const zoomed = await pageOffset(page, 14);
      await liftFinger(session);

      expect(Math.abs(zoomed.x - (2 * fitted.x - middle.x))).toBeLessThan(
        CLOSE_PX,
      );
      expect(Math.abs(zoomed.y - (2 * fitted.y - middle.y))).toBeLessThan(
        CLOSE_PX,
      );
    });
  },
);

test.describe("a book read right to left", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND, OPENING),
      openBook: () => ({
        ...readerBook(OPENING),
        readingDirection: "rightToLeft",
      }),
    },
  });

  test("pans a page zoomed by a double tap both ways under the finger, stopping at its edges", async ({
    page,
  }) => {
    await expectZoomedPagePans(page);
  });
});

const SWIPES = [
  { direction: "leftToRight", turn: "next", to: 15, way: -1 },
  { direction: "leftToRight", turn: "previous", to: 13, way: 1 },
  { direction: "rightToLeft", turn: "next", to: 15, way: 1 },
  { direction: "rightToLeft", turn: "previous", to: 13, way: -1 },
] as const;

for (const { screen, use } of [
  { screen: "this screen", use: {} },
  { screen: "a small phone", use: { viewport: SMALL_PHONE } },
]) {
  for (const { direction, turn, to, way } of SWIPES) {
    test.describe(
      `a swipe to the ${turn} page of a ${direction} book on ${screen}`,
      { tag: "@native" },
      () => {
        test.use({
          ...use,
          backend: {
            ...readerBackend(DEFAULT_BACKEND, OPENING),
            openBook: () => ({
              ...readerBook(OPENING),
              readingDirection: direction,
            }),
          },
        });

        test("slides on from under the finger without a stop, though that page is still on its way", async ({
          page,
        }) => {
          await page.clock.install();
          await slidesFollowTheClock(page);
          await servePages(page, (_route, index) =>
            index === to - 1 ? new Promise(() => undefined) : Promise.resolve(),
          );
          await openBookWith(page, { pageTurn: "slide" });
          const session = await page.context().newCDPSession(page);
          const from = {
            x: viewportOf(page).width / 2,
            y: viewportOf(page).height * ABOVE_THE_NOTICES,
          };
          const left = page.getByRole("main").locator('img[alt="Page 14"]');
          const placed = async () =>
            (await left.boundingBox())?.x ?? Number.NaN;
          const start = await placed();

          await fingerDown(session, from);
          await panFinger(page, session, {
            from,
            to: movedBy(from, { x: way * SWIPE_PX, y: 0 }),
          });
          await stopTheClock(page);
          const places = [await placed()];
          await liftFinger(session);
          await expect.poll(() => slidesUnderWay(page)).toBeGreaterThan(0);
          while ((await slidesUnderWay(page)) > 0) {
            places.push(await placed());
            await page.clock.runFor(FRAME_MS);
          }

          const gone = places.map((x) => (x - start) * way);
          const offScreen = gone.findIndex(
            (px) => px >= viewportOf(page).width - CLOSE_PX,
          );
          const onScreen = gone.slice(0, offScreen);
          expect(offScreen).toBeGreaterThan(FRAMES_TO_SET_OFF);
          expect(gone[0]).toBeGreaterThan(FINGER_SLOP_PX);
          expect(onScreen).toEqual(
            onScreen.toSorted((one, other) => one - other),
          );
          expect(gone[FRAMES_TO_SET_OFF]).toBeGreaterThan(gone[0] ?? 0);
          await expectOnPage(page, to);
        });
      },
    );
  }
}

test.describe("at the end of a book", { tag: "@native" }, () => {
  const THREE_BEFORE_THE_END = {
    reading: { state: "started", page: PAGE_COUNT - 3 },
    startPage: PAGE_COUNT - 4,
  } as const;
  const ON_THE_LAST_PAGE = {
    reading: { state: "started", page: PAGE_COUNT },
    startPage: PAGE_COUNT - 1,
  } as const;
  const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);
  const SERIES_PAGE = new RegExp(`/series/${BOOK_SERIES_ID}$`);
  const SKIP_UP_NEXT_KEY = "omnileaf.skipUpNext";
  const FINISHED = `${BOOK_TITLE} finished`;
  const ZOOMED_DRAG_PX = -150;

  async function openNear(
    page: Page,
    shownFirst: number,
    {
      stored = {},
      look = { pageTurn: "slide" },
    }: { stored?: Record<string, string>; look?: object } = {},
  ): Promise<void> {
    await page.addInitScript(
      ({ key, value, guides, entries }) => {
        localStorage.setItem(key, value);
        for (const guide of [...guides, ...Object.keys(entries)]) {
          localStorage.setItem(guide, entries[guide] ?? "seen");
        }
      },
      {
        key: LOOK_KEY,
        value: JSON.stringify(look),
        guides: GUIDES_SEEN,
        entries: stored,
      },
    );
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(shownPage(page, shownFirst)).toBeVisible();
  }

  async function recordMostPainted(page: Page): Promise<void> {
    await page.evaluate(() => {
      window.omnileafMostPainted = 0;
      window.omnileafRecording = true;
      const record = (): void => {
        if (window.omnileafRecording !== true) {
          return;
        }
        const painted = document.querySelectorAll("main [data-turns]").length;
        window.omnileafMostPainted = Math.max(
          window.omnileafMostPainted ?? 0,
          painted,
        );
        requestAnimationFrame(record);
      };
      requestAnimationFrame(record);
    });
  }

  async function stopRecordingMostPainted(page: Page): Promise<number> {
    return page.evaluate(() => {
      window.omnileafRecording = false;
      return window.omnileafMostPainted ?? 0;
    });
  }

  async function holdToTheEnd(page: Page): Promise<number> {
    const session = await page.context().newCDPSession(page);
    await recordMostPainted(page);
    await holdKey(page, session, ARROW_RIGHT);
    await expect.poll(() => slidesRunning(page)).toBe(0);
    await waitFrames(page, FRAMES_TO_SETTLE);
    return stopRecordingMostPainted(page);
  }

  test.describe("held at three pages before it", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: (id) => ({
          ...readerBook(id === BOOK_ID ? THREE_BEFORE_THE_END : NOT_STARTED),
          id,
        }),
      },
    });

    test("ends a held key at rest on Up next, never painting more than three pages", async ({
      page,
    }) => {
      await openNear(page, PAGE_COUNT - 3);

      const mostPainted = await holdToTheEnd(page);

      expect(mostPainted).toBeLessThanOrEqual(MOST_CELLS_DRAWN);
      await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
      expect(
        await page
          .locator("main [data-turns]")
          .evaluateAll((cells) =>
            cells.map((cell) => cell.getAttribute("data-turns")),
          ),
      ).toEqual(["0"]);
    });

    test("ends a held key at rest on the next book's first page with Skip Up next on", async ({
      page,
    }) => {
      await openNear(page, PAGE_COUNT - 3, {
        stored: { [SKIP_UP_NEXT_KEY]: "on" },
      });

      const mostPainted = await holdToTheEnd(page);

      expect(mostPainted).toBeLessThanOrEqual(MOST_CELLS_DRAWN);
      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
      await expect(shownPage(page, 1)).toBeVisible();
      await waitFrames(page, FRAMES_TO_SETTLE);
      expect(await pageNumber(page)).toBe(1);
    });
  });

  test.describe("held back from a few pages in", () => {
    const FOUR_PAGES_IN = {
      reading: { state: "started", page: 4 },
      startPage: 3,
    } as const;

    test.use({ backend: readerBackend(DEFAULT_BACKEND, FOUR_PAGES_IN) });

    test("ends a held key at rest on the first page, not in the book before", async ({
      page,
    }) => {
      await openNear(page, 4);
      const session = await page.context().newCDPSession(page);

      await holdKey(page, session, ARROW_LEFT);
      await expect.poll(() => slidesRunning(page)).toBe(0);
      await waitFrames(page, FRAMES_TO_SETTLE);

      await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
      expect(await pageNumber(page)).toBe(1);
    });
  });

  test.describe("on Up next", () => {
    const QUICKER_THAN_A_DOUBLE_TAP_MS = 150;
    const DOUBLE_TAP_GAPS_WELL_INSIDE_ITS_WINDOW_MS = [45, 150];

    test.use({ backend: readerBackend(DEFAULT_BACKEND, ON_THE_LAST_PAGE) });

    async function openUpNext(
      page: Page,
      {
        look = { pageTurn: "slide" },
        nextKey = "ArrowRight",
      }: { look?: object; nextKey?: string } = {},
    ): Promise<CDPSession> {
      await openNear(page, PAGE_COUNT, { look });
      await page.keyboard.press(nextKey);
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
      await settle(page.getByRole("main"));
      return page.context().newCDPSession(page);
    }

    async function dragFrom(
      page: Page,
      session: CDPSession,
      start: Locator,
    ): Promise<void> {
      const from = await centreOf(start);
      await fingerDown(session, from);
      await moveFinger(
        session,
        from,
        movedBy(from, { x: ZOOMED_DRAG_PX, y: 0 }),
      );
      await liftFinger(session);
      await expect.poll(() => slidesRunning(page)).toBeLessThanOrEqual(1);
    }

    test("turns on with a touch drag that starts on its card", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await dragFrom(
        page,
        session,
        page.getByRole("heading", { level: 2, name: "Up next" }),
      );

      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    });

    test("turns on rather than presses a button a touch drag starts on", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await dragFrom(
        page,
        session,
        page.getByRole("link", { name: "Back to the series" }),
      );

      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    });

    test("presses a button on a touch tap", async ({ page }) => {
      const session = await openUpNext(page);

      await tap(
        session,
        await centreOf(page.getByRole("link", { name: "Back to the series" })),
      );

      await expect(page).toHaveURL(SERIES_PAGE);
    });

    test("does not zoom on a double tap", async ({ page }) => {
      const session = await openUpNext(page);
      const blank = await page.evaluate(() => {
        const x = window.innerWidth / 2;
        for (let y = window.innerHeight - 1; y > 0; y -= 1) {
          const name = document
            .elementFromPoint(x, y)
            ?.getAttribute("aria-label");
          if (name === "Show the controls" || name === "Hide the controls") {
            return { x, y };
          }
        }
        throw new Error("Up next leaves no room to tap its page");
      });

      await doubleTap(session, blank);
      await waitPastDoubleTap(page);

      await expect(page.getByText("200%", { exact: false })).toHaveCount(0);
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
    });

    test("presses a button at once on a tap, without waiting out a double tap", async ({
      page,
    }) => {
      const session = await openUpNext(page);
      const back = page.getByRole("link", { name: "Back to the series" });
      await back.evaluate((link) => {
        link.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            link.dataset.pressedAfter = String(
              performance.now() - Number(link.dataset.liftedAt),
            );
          },
          { capture: true },
        );
        link.addEventListener("pointerup", () => {
          link.dataset.liftedAt = String(performance.now());
        });
      });

      await tap(session, await centreOf(back));

      await expect(back).toHaveAttribute("data-pressed-after");
      expect(
        Number(await back.getAttribute("data-pressed-after")),
      ).toBeLessThan(QUICKER_THAN_A_DOUBLE_TAP_MS);
    });

    for (const look of [{ pageTurn: "slide" }, INSTANT_TURNS] as const) {
      test(`turns on to the next book on a touch tap on its card over the next page's zone with ${look.pageTurn}`, async ({
        page,
      }) => {
        const session = await openUpNext(page, { look });

        await tap(session, await overTheZone(cardHeader(page), "next"));

        await expect(page).toHaveURL(NEXT_BOOK_PAGE);
      });

      test(`turns back to the last page on a touch tap on its card over the previous page's zone with ${look.pageTurn}`, async ({
        page,
      }) => {
        const session = await openUpNext(page, { look });

        await tap(session, await overTheZone(cardHeader(page), "previous"));

        await expect(
          page.getByRole("heading", { level: 2, name: FINISHED }),
        ).toBeHidden();
        await expectOnPage(page, PAGE_COUNT);
      });
    }

    test("turns on to the next book on a touch tap on its hint over the next page's zone", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await tap(session, await overTheZone(hint(page), "next"));

      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    });

    test("stays on Up next on a touch tap on its card over the middle zone", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await tap(session, await overTheZone(cardHeader(page), "middle"));
      await waitPastDoubleTap(page);

      await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
    });

    test("does not zoom on a double tap on its card over the middle zone", async ({
      page,
    }) => {
      const session = await openUpNext(page);
      const middle = await overTheZone(cardHeader(page), "middle");

      await doubleTap(session, middle);
      await waitPastDoubleTap(page);

      await expect(page.getByText("200%", { exact: false })).toHaveCount(0);
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
    });

    test("presses Back to the series on a touch tap over the next page's zone, never turning on", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await tap(
        session,
        await overTheZone(
          page.getByRole("link", { name: "Back to the series" }),
          "next",
        ),
      );

      await expect(page).toHaveURL(SERIES_PAGE);
    });

    test("presses Read the next book on a touch tap over the previous page's zone, never turning back", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await tap(
        session,
        await overTheZone(
          page.getByRole("link", { name: `Read ${NEXT_BOOK.title}` }),
          "previous",
        ),
      );

      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    });

    test("presses its way back on a touch tap over the previous page's zone, never turning back", async ({
      page,
    }) => {
      const session = await openUpNext(page);

      await tap(
        session,
        await overTheZone(
          page.getByRole("navigation").getByRole("link").first(),
          "previous",
        ),
      );

      await expect(page).toHaveURL(SERIES_PAGE);
    });

    test("turns Skip this screen on with a touch tap over the next page's zone, staying on Up next", async ({
      page,
    }) => {
      const session = await openUpNext(page);
      const skip = page.getByRole("switch", { name: "Skip this screen" });

      await tap(session, await overTheZone(skip, "next"));

      await expect(skip).toBeChecked();
      await waitPastDoubleTap(page);
      await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
    });

    test.describe("with the next book opening on its first page", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          openBook: (id) => ({
            ...readerBook(id === BOOK_ID ? ON_THE_LAST_PAGE : NOT_STARTED),
            id,
          }),
        },
      });

      for (const gapMs of DOUBLE_TAP_GAPS_WELL_INSIDE_ITS_WINDOW_MS) {
        test(`turns on once on a double tap ${String(gapMs)} ms apart on its card over the next page's zone while Up next slides away`, async ({
          page,
        }) => {
          const session = await openUpNext(page);
          const forward = await overTheZone(cardHeader(page), "next");

          const fingerAtMs = Date.now();
          await tapStamped(session, { at: forward, fingerAtMs });
          await waitInPage(page, gapMs);
          await tapStamped(session, {
            at: forward,
            fingerAtMs: fingerAtMs + gapMs,
          });
          await expect(page).toHaveURL(NEXT_BOOK_PAGE);
          await expect(shownPage(page, 1)).toBeVisible();
          await waitPastDoubleTap(page);

          expect(await pageNumber(page)).toBe(1);
        });
      }

      test("leaves the next book on its first page when a double tap's second tap lands in it with Instant", async ({
        page,
      }) => {
        const session = await openUpNext(page, {
          look: INSTANT_TURNS,
        });
        const forward = await overTheZone(cardHeader(page), "next");
        await watchPressesAndLifts(page);

        const fingerAtMs = Date.now();
        await tapStamped(session, { at: forward, fingerAtMs });
        await waitForTheReaderOf(page, NEXT_BOOK.id);
        await tapStamped(session, {
          at: forward,
          fingerAtMs: fingerAtMs + TAPS_APART_MS,
        });
        await expect(shownPage(page, 1)).toBeVisible();
        await waitPastDoubleTap(page);

        const second = await secondPress(page);
        expect(second.path).toMatch(NEXT_BOOK_PAGE);
        expect(second.afterFirstLiftMs).toBeLessThan(DOUBLE_TAP_WINDOW_MS);
        expect(await pageNumber(page)).toBe(1);
      });

      test("leaves the next book on its first page when a double tap's second tap is handled long after the finger", async ({
        page,
      }) => {
        const session = await openUpNext(page, {
          look: INSTANT_TURNS,
        });
        const forward = await overTheZone(cardHeader(page), "next");

        const fingerAtMs = Date.now();
        await tapStamped(session, { at: forward, fingerAtMs });
        await waitForTheReaderOf(page, NEXT_BOOK.id);
        await expect(shownPage(page, 1)).toBeVisible();
        await waitPastDoubleTap(page);
        await tapStamped(session, {
          at: forward,
          fingerAtMs: fingerAtMs + TAPS_APART_MS,
        });
        await waitPastDoubleTap(page);

        expect(await pageNumber(page)).toBe(1);
      });

      test("turns the next book's page on a tap once the double tap's window has passed", async ({
        page,
      }) => {
        const session = await openUpNext(page, {
          look: INSTANT_TURNS,
        });
        const forward = await overTheZone(cardHeader(page), "next");

        await tap(session, forward);
        await waitForTheReaderOf(page, NEXT_BOOK.id);
        await expect(shownPage(page, 1)).toBeVisible();
        await waitPastDoubleTap(page);
        await tap(session, forward);

        await expectOnPage(page, 2);
      });
    });

    test.describe("read right to left", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          openBook: () => ({
            ...readerBook(ON_THE_LAST_PAGE),
            readingDirection: "rightToLeft",
          }),
        },
      });

      test("turns on to the next book on a touch tap on its card over the next page's zone on the left", async ({
        page,
      }) => {
        const session = await openUpNext(page, { nextKey: "ArrowLeft" });
        const forward = await overTheZone(cardHeader(page), "next");

        await tap(session, forward);

        expect(forward.x).toBeLessThan(viewportOf(page).width / 2);
        await expect(page).toHaveURL(NEXT_BOOK_PAGE);
      });

      test("turns back to the last page on a touch tap on its card over the previous page's zone on the right", async ({
        page,
      }) => {
        const session = await openUpNext(page, { nextKey: "ArrowLeft" });
        const back = await overTheZone(cardHeader(page), "previous");

        await tap(session, back);

        expect(back.x).toBeGreaterThan(viewportOf(page).width / 2);
        await expect(
          page.getByRole("heading", { level: 2, name: FINISHED }),
        ).toBeHidden();
        await expectOnPage(page, PAGE_COUNT);
      });
    });

    test.describe("at the end of the series", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          openBook: () => ({ ...readerBook(ON_THE_LAST_PAGE), next: null }),
        },
      });

      test("goes back to the series on a touch tap on its card over the next page's zone", async ({
        page,
      }) => {
        const session = await openUpNext(page);

        await tap(session, await overTheZone(cardHeader(page), "next"));

        await expect(page).toHaveURL(SERIES_PAGE);
      });
    });
  });

  test.describe("on Up next in the long strip", () => {
    test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

    test("turns on to the next book on a touch tap on its words over the scroll down zone", async ({
      page,
    }) => {
      await openLongStrip(page);
      await page.locator("[data-strip]").evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expectOnPage(page, PAGE_COUNT);
      await page.keyboard.press("ArrowDown");
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeVisible();
      const session = await page.context().newCDPSession(page);

      await tap(session, await overTheZone(hint(page), "scrollDown"));

      await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    });

    test.describe("with the next book opening as its own book", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          openBook: (id) => ({ ...tallStripBook(), id }),
        },
      });

      test("leaves the next book at its top when a double tap's second tap lands in it", async ({
        page,
      }) => {
        await openLongStrip(page);
        const strip = page.locator("[data-strip]");
        await strip.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await expectOnPage(page, PAGE_COUNT);
        await page.keyboard.press("ArrowDown");
        await expect(
          page.getByRole("heading", { level: 2, name: FINISHED }),
        ).toBeVisible();
        const session = await page.context().newCDPSession(page);
        const forward = await overTheZone(hint(page), "scrollDown");
        await watchPressesAndLifts(page);

        const fingerAtMs = Date.now();
        await tapStamped(session, { at: forward, fingerAtMs });
        await waitForTheReaderOf(page, NEXT_BOOK.id);
        await tapStamped(session, {
          at: forward,
          fingerAtMs: fingerAtMs + TAPS_APART_MS,
        });
        await waitPastDoubleTap(page);

        const second = await secondPress(page);
        expect(second.path).toMatch(NEXT_BOOK_PAGE);
        expect(second.afterFirstLiftMs).toBeLessThan(DOUBLE_TAP_WINDOW_MS);
        expect(
          await strip.evaluate((element) => element.scrollTop),
        ).toBeLessThan(CLOSE_PX);
      });
    });
  });

  test.describe("zoomed on its last page", () => {
    test.use({ backend: readerBackend(DEFAULT_BACKEND, ON_THE_LAST_PAGE) });

    test("pans rather than brings Up next in on a drag", async ({ page }) => {
      await openNear(page, PAGE_COUNT);
      const session = await page.context().newCDPSession(page);
      await hideControls(page, session);
      await doubleTapToZoom(page, session);
      const upNext = page.locator("[data-up-next]");
      const middle = await centreOf(page.locator("[data-shown-page]"));

      await fingerDown(session, middle);
      await moveFinger(
        session,
        middle,
        movedBy(middle, { x: ZOOMED_DRAG_PX, y: 0 }),
      );
      const isInViewMidDrag = await upNext.evaluate((element) =>
        element.checkVisibility({ visibilityProperty: true }),
      );
      await liftFinger(session);
      await expect.poll(() => slidesRunning(page)).toBe(0);

      expect(isInViewMidDrag).toBe(false);
      await expect(
        page.getByRole("heading", { level: 2, name: FINISHED }),
      ).toBeHidden();
      await expectOnPage(page, PAGE_COUNT);
    });
  });
});
