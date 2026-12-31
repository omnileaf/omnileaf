import type { Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  readerBook,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import { devToolsFinger, type Point, twoFingersOn } from "./touch-finger.ts";

const NEAR_SHARE = 0.004;
const RESTING_HALF_GAP = 40;
const TWICE = 110;
const PAN = 40;
const LARGEST_SCALE = 5;
const NEARLY_THE_LARGEST = 360;
const FRAMES_AFTER_TURN = 12;

const DEVICES = {
  "android-phone": { width: 426, height: 952 },
  "android-tablet": { width: 820, height: 1180 },
} as const;

interface WindowSize {
  readonly width: number;
  readonly height: number;
}

interface Reading {
  readonly name: string;
  readonly look: object;
  readonly isStrip?: boolean;
  readonly turns?: number;
  readonly number: number;
  readonly fingers: { readonly across: number; readonly down: number };
}

const READINGS: readonly [Reading, ...Reading[]] = [
  {
    name: "one page",
    look: { layout: "one" },
    number: 1,
    fingers: { across: 0.6, down: 0.55 },
  },
  {
    name: "one page at Fit width",
    look: { layout: "one", fit: "width" },
    number: 1,
    fingers: { across: 0.6, down: 0.55 },
  },
  {
    name: "two pages",
    look: { layout: "two" },
    turns: 1,
    number: 3,
    fingers: { across: 0.7, down: 0.52 },
  },
  {
    name: "one page upright and two on its side",
    look: { layout: "automatic" },
    turns: 2,
    number: 3,
    fingers: { across: 0.6, down: 0.55 },
  },
  {
    name: "the long strip",
    look: {},
    isStrip: true,
    number: 1,
    fingers: { across: 0.6, down: 0.6 },
  },
];

interface Shares {
  readonly across: number;
  readonly down: number;
}

/** The shares of the page the middle of the screen can fall on before the window would show past an edge. */
interface Reach {
  readonly least: number;
  readonly most: number;
}

interface DrawnFrame extends Shares {
  readonly reach: { readonly across: Reach; readonly down: Reach };
  readonly width: number;
  readonly scale: number;
}

/** Where the middle of the screen falls when `wanted` is asked for: a page rests at its edge, and in the middle of a window it fits. */
function withinReach(wanted: number, { least, most }: Reach): number {
  return least > most
    ? (least + most) / 2
    : Math.min(most, Math.max(least, wanted));
}

/** How far a pan has to have moved the page to count, which is up to its edge where that is nearer. */
function leastPan(share: number, from: number, reach: Reach): number {
  return Math.min(share, withinReach(from + share, reach) - from - NEAR_SHARE);
}

interface Recorder {
  readonly framesSoFar: () => DrawnFrame[];
}

declare global {
  interface Window {
    pinchRecorder?: Recorder;
  }
}

async function openReader(
  page: Page,
  reading: Reading,
  beforeEachPage?: (index: number) => Promise<void>,
): Promise<void> {
  await markStripSeen(page, {
    ...(reading.isStrip === true
      ? {}
      : { [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight" }),
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({
      ...INSTANT_TURNS,
      ...reading.look,
    }),
  });
  await servePages(page, (_, index) =>
    beforeEachPage === undefined ? Promise.resolve() : beforeEachPage(index),
  );
  await page.goto(`/read/${BOOK_ID}`);
  if (reading.isStrip === true) {
    await expect(page.locator("[data-strip]")).toBeVisible();
  } else {
    await waitForTheBook(page);
  }
  for (let turn = 0; turn < (reading.turns ?? 0); turn += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(
    page.getByRole("img", {
      name: `Page ${String(reading.number)}`,
      exact: true,
    }),
  ).toBeInViewport();
  await framesPassed(page);
}

/** Notes where the middle of the screen falls on the page in every frame, once that frame is painted, and skips a size that came after it, which no frame has drawn yet. */
async function recordFrames(page: Page, number: number): Promise<void> {
  await page.evaluate((shownPage) => {
    const frames: DrawnFrame[] = [];
    const widthNow = (): number => document.documentElement.clientWidth;
    let drawnWidth = widthNow();
    const note = (): void => {
      if (drawnWidth !== widthNow()) {
        return;
      }
      const viewport = window.visualViewport;
      const picture = document
        .querySelector(`main img[alt="Page ${String(shownPage)}"]`)
        ?.getBoundingClientRect();
      if (viewport === null || picture === undefined) {
        throw new Error("no page is on the screen");
      }
      const [, zoomed] =
        /(\d+)%/u.exec(
          document.querySelector("[data-reader-zoom]")?.textContent ?? "",
        ) ?? [];
      const across = viewport.offsetLeft + viewport.width / 2 - picture.left;
      const down = viewport.offsetTop + viewport.height / 2 - picture.top;
      const pages = [
        ...document.querySelectorAll(
          'main [data-turns="0"] img[data-page-artwork]',
        ),
      ].map((page) => page.getBoundingClientRect());
      const { width, height } = viewport;
      const isStrip = pages.length === 0;
      const reachOf = (
        start: number,
        end: number,
        pageStart: number,
        size: number,
        window: number,
      ): Reach =>
        isStrip
          ? { least: -Infinity, most: Infinity }
          : {
              least: (start + window / 2 - pageStart) / size,
              most: (end - window / 2 - pageStart) / size,
            };
      frames.push({
        reach: {
          across: reachOf(
            Math.min(...pages.map(({ left }) => left)),
            Math.max(...pages.map(({ right }) => right)),
            picture.left,
            picture.width,
            width,
          ),
          down: reachOf(
            picture.top,
            picture.bottom,
            picture.top,
            picture.height,
            height,
          ),
        },
        width: drawnWidth,
        scale: zoomed === undefined ? 1 : Number(zoomed) / 100,
        across: across / picture.width,
        down: down / picture.height,
      });
    };
    const painted = new MessageChannel();
    painted.port1.onmessage = note;
    const eachFrame = (): void => {
      drawnWidth = widthNow();
      painted.port2.postMessage(null);
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
    window.pinchRecorder = { framesSoFar: () => frames.splice(0) };
  }, number);
}

function framesSoFar(page: Page): Promise<DrawnFrame[]> {
  return page.evaluate(() => window.pinchRecorder?.framesSoFar() ?? []);
}

/** Collects every frame drawn at the wanted width, until there are enough. */
async function framesAt(page: Page, width: number): Promise<DrawnFrame[]> {
  const frames: DrawnFrame[] = [];
  await expect
    .poll(async () => {
      frames.push(...(await framesSoFar(page)));
      return frames.filter((frame) => frame.width === width).length;
    })
    .toBeGreaterThanOrEqual(FRAMES_AFTER_TURN);
  return frames.filter((frame) => frame.width === width);
}

async function restingPlace(page: Page): Promise<DrawnFrame> {
  await framesPassed(page);
  await framesSoFar(page);
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  const last = (await framesAt(page, width)).at(-1);
  if (last === undefined) {
    throw new Error("no frame was drawn");
  }
  return last;
}

async function expectHeldThroughTurn(
  page: Page,
  to: WindowSize,
  wanted: DrawnFrame,
): Promise<void> {
  await framesSoFar(page);
  await page.setViewportSize(to);
  for (const frame of await framesAt(page, to.width)) {
    const said = JSON.stringify({ wanted, frame });
    expect(Math.abs(frame.scale - wanted.scale), said).toBeLessThan(0.01);
    const across = withinReach(wanted.across, frame.reach.across);
    const down = withinReach(wanted.down, frame.reach.down);
    expect(Math.abs(frame.across - across), said).toBeLessThan(NEAR_SHARE);
    expect(Math.abs(frame.down - down), said).toBeLessThan(NEAR_SHARE);
  }
}

function turned({ width, height }: WindowSize): WindowSize {
  return { width: height, height: width };
}

function fingersOn(window: WindowSize, { fingers }: Reading): Point {
  return {
    x: window.width * fingers.across,
    y: window.height * fingers.down,
  };
}

async function pinch(
  page: Page,
  window: WindowSize,
  reading: Reading,
  halfGap = TWICE,
): Promise<void> {
  const fingers = await twoFingersOn(
    page,
    fingersOn(window, reading),
    RESTING_HALF_GAP,
  );
  await fingers.spreadTo(halfGap);
  await fingers.release();
  await atRest(page);
}

/** A page let go past an edge or a limit eases back before it rests. */
function atRest(page: Page): Promise<void> {
  return settle(page.locator("[data-reader-preview]"));
}

/** Drags one finger from the middle of the screen, by px of a page that is not zoomed. */
async function pan(
  page: Page,
  window: WindowSize,
  zoom: number,
  by: { readonly x: number; readonly y: number },
): Promise<void> {
  const scale = await page.evaluate(() => visualViewport?.scale ?? 1);
  const finger = await devToolsFinger(
    page,
    { x: window.width / 2 / scale, y: window.height / 2 / scale },
    { steps: 8, afterEachMove: () => framesPassed(page) },
  );
  await finger.to((by.x * zoom) / scale, (by.y * zoom) / scale);
  await finger.release();
  await atRest(page);
}

for (const [device, upright] of Object.entries(DEVICES)) {
  test.describe(`a pinched page on ${device}`, { tag: "@native" }, () => {
    test.use({ viewport: upright });
    test.skip(
      ({ platform }) => platform !== "android",
      "two real fingers through Chromium's protocol, on Android's layout",
    );

    for (const reading of READINGS) {
      test.describe(reading.name, () => {
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            openBook: () =>
              reading.isStrip === true
                ? tallStripBook()
                : readerBook(NOT_STARTED),
          },
        });

        test("keeps the middle of the screen through a turn and back", async ({
          page,
        }) => {
          await openReader(page, reading);
          await recordFrames(page, reading.number);
          await pinch(page, upright, reading);
          const wanted = await restingPlace(page);
          expect(wanted.scale).toBeGreaterThan(1.5);

          await expectHeldThroughTurn(page, turned(upright), wanted);
          await expectHeldThroughTurn(page, upright, wanted);
        });

        test("keeps the middle while both fingers still hold it", async ({
          page,
        }) => {
          await openReader(page, reading);
          await recordFrames(page, reading.number);
          const fingers = await twoFingersOn(
            page,
            fingersOn(upright, reading),
            RESTING_HALF_GAP,
          );
          await fingers.spreadTo(TWICE);
          const wanted = await restingPlace(page);
          expect(wanted.scale).toBeGreaterThan(1.5);

          await expectHeldThroughTurn(page, turned(upright), wanted);
          await fingers.release();
          await expectHeldThroughTurn(page, upright, wanted);
        });

        test("keeps where a pan after the pinch came to rest", async ({
          page,
        }) => {
          await openReader(page, reading);
          await recordFrames(page, reading.number);
          await pinch(page, upright, reading);
          const pinched = await restingPlace(page);
          await pan(page, upright, pinched.scale, { x: -PAN, y: 0 });
          await pan(page, upright, pinched.scale, { x: 0, y: -PAN });
          const wanted = await restingPlace(page);
          expect(wanted.across - pinched.across).toBeGreaterThan(
            leastPan(0.02, pinched.across, pinched.reach.across),
          );
          expect(wanted.down - pinched.down).toBeGreaterThan(
            leastPan(0.01, pinched.down, pinched.reach.down),
          );

          await expectHeldThroughTurn(page, turned(upright), wanted);
          await expectHeldThroughTurn(page, upright, wanted);
        });

        test("keeps the middle at the largest zoom", async ({ page }) => {
          await openReader(page, reading);
          await recordFrames(page, reading.number);
          await pinch(page, upright, reading, NEARLY_THE_LARGEST);
          await pinch(page, upright, reading, NEARLY_THE_LARGEST);
          const wanted = await restingPlace(page);
          expect(wanted.scale).toBe(LARGEST_SCALE);

          await expectHeldThroughTurn(page, turned(upright), wanted);
          await expectHeldThroughTurn(page, upright, wanted);
        });
      });
    }
  });
}

test.describe("a pinched page's side on a phone", { tag: "@native" }, () => {
  const upright = DEVICES["android-phone"];
  const [onePage] = READINGS;
  test.use({
    viewport: upright,
    backend: { ...DEFAULT_BACKEND, openBook: () => readerBook(NOT_STARTED) },
  });
  test.skip(
    ({ platform }) => platform !== "android",
    "two real fingers through Chromium's protocol, on Android's layout",
  );

  test("comes back to the middle after a turn that had no room to centre it", async ({
    page,
  }) => {
    await openReader(page, onePage);
    await recordFrames(page, onePage.number);
    await pinch(page, upright, onePage);
    const { scale } = await restingPlace(page);
    await pan(page, upright, scale, { x: upright.width / 8, y: 0 });
    const wanted = await restingPlace(page);

    const onItsSide = turned(upright);
    await page.setViewportSize(onItsSide);
    const last = (await framesAt(page, onItsSide.width)).at(-1);
    expect(last?.across).toBeGreaterThan(wanted.across + 0.05);

    await expectHeldThroughTurn(page, upright, wanted);
  });
});

test.describe("a pinched long strip on a phone", { tag: "@native" }, () => {
  const upright = DEVICES["android-phone"];
  const second: Reading = {
    name: "the second page of a strip",
    look: {},
    isStrip: true,
    number: 2,
    fingers: { across: 0.6, down: 0.6 },
  };
  test.use({
    viewport: upright,
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => {
        const book = tallStripBook();
        return {
          ...book,
          reading: { state: "started", page: 2 },
          startPage: 1,
          pages: book.pages.map((bookPage, index) =>
            index === 0 ? { ...bookPage, size: null } : bookPage,
          ),
        };
      },
    },
  });
  test.skip(
    ({ platform }) => platform !== "android",
    "two real fingers through Chromium's protocol, on Android's layout",
  );

  test("keeps the middle when the page above takes its picture's shape", async ({
    page,
  }) => {
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openReader(page, second, (index) =>
      index === 0 ? released : Promise.resolve(),
    );
    await recordFrames(page, second.number);
    await pinch(page, upright, second);
    const wanted = await restingPlace(page);
    expect(wanted.scale).toBeGreaterThan(1.5);
    const topOfSecond = (): Promise<number> =>
      page
        .getByRole("img", { name: "Page 2", exact: true })
        .evaluate(
          (image) =>
            image.getBoundingClientRect().top +
            (image.closest("[data-strip]")?.scrollTop ?? 0),
        );
    const before = await topOfSecond();
    await framesSoFar(page);

    release();

    await expect.poll(topOfSecond).toBeLessThan(before - 100);
    for (const frame of await framesAt(page, upright.width)) {
      const said = JSON.stringify({ wanted, frame });
      expect(Math.abs(frame.across - wanted.across), said).toBeLessThan(
        NEAR_SHARE,
      );
      expect(Math.abs(frame.down - wanted.down), said).toBeLessThan(NEAR_SHARE);
    }
  });
});
