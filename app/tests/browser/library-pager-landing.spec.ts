import type { CDPSession, Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryCategory,
  type Platform,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { entry } from "./history-entries.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const CATEGORIES = [
  { id: "manga", name: "Manga" },
  { id: "comics", name: "Comics" },
] as LibraryCategory[];
const SWIPE_PX = 200;
const SHORT_DRAG_PX = 40;
const FINGER_STEPS = 6;
const RESTING_MS = 150;
const SCROLLED_PX = 1500;
const SCROLLED_A_LITTLE_PX = 40;
const STILL_PX = 1;
const QUIET_FRAMES = 20;
const FRAMES_WHILE_HELD = 10;
const SETTLED_WITHIN_MS = 10_000;
const FINGER_ID = 1;
const EDGE_CLEARANCE_PX = 32;
const TOUCH = { pointerType: "touch", pointerId: 7, isPrimary: true } as const;
const UNFINISHED = Array.from({ length: 5 }, (_, index) =>
  entry(index + 1, "2026-10-08T20:00:00Z", {
    state: "page",
    page: 10,
    pageCount: 40,
  }),
);

interface Library {
  readonly all: ReturnType<typeof sampleSeries>;
  readonly manga: ReturnType<typeof sampleSeries>;
  readonly comics: ReturnType<typeof sampleSeries>;
}

interface Setting {
  readonly showsContinueRow: boolean;
  readonly reducedMotions?: (channel: FakeChannel<boolean>) => void;
}

const reads: HeldReads = { isHolding: false, waiting: [] };

function held<Asked extends unknown[], Answer>(
  answer: (...asked: Asked) => Answer | Promise<Answer>,
): (...asked: Asked) => Promise<Answer> {
  return async (...asked) => {
    await answerOnceReleased(reads);
    return answer(...asked);
  };
}

function backendWith(library: Library, setting: Setting): FakeBackend {
  const inCategory = (category: string) =>
    ({ manga: library.manga, comics: library.comics })[category] ?? [];
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android" satisfies Platform),
    librarySeries: held(pagedSeries(() => library.all)),
    librarySeriesCount: held(() => library.all.length),
    libraryCategories: () => [...CATEGORIES],
    categorySeries: held((category: string, after, listing) =>
      pagedSeries(() => inCategory(category))(after, listing),
    ),
    categorySeriesCount: held(
      (category: string) => inCategory(category).length,
    ),
    libraryView: () => ({
      ...DEFAULT_LIBRARY_VIEW,
      showsContinueRow: setting.showsContinueRow,
    }),
    readingHistory: held((_after, of) => ({
      entries: of.kind === "unfinished" ? [...UNFINISHED] : [],
      next: null,
    })),
    watchSystemReducedMotion: (channel) => {
      setting.reducedMotions?.(channel);
      return null;
    },
  };
}

interface PageFrame {
  readonly covers: Readonly<Record<string, number>>;
  readonly emptyTitle: number | undefined;
  readonly role: string | undefined;
  readonly isMoving: boolean;
}

interface Recording {
  readonly frames: PageFrame[];
  readonly lifted: number | undefined;
}

declare global {
  interface Window {
    __omnileafPagerFrames?: Recording;
    __omnileafStopPagerFrames?: () => void;
  }
}

function recordFramesOf(key: string): void {
  const recording: { frames: PageFrame[]; lifted: number | undefined } = {
    frames: [],
    lifted: undefined,
  };
  let isRecording = true;
  const frameNow = (): PageFrame => {
    const main = document.querySelector("main");
    const shown = main?.getBoundingClientRect();
    const tabPage = document.querySelector<HTMLElement>(
      `[data-tab-page="${CSS.escape(key)}"]`,
    );
    const track = document.querySelector("[data-pager-page]")?.parentElement;
    const covers: Record<string, number> = {};
    for (const link of tabPage?.querySelectorAll("a[href^='/series/']") ?? []) {
      const box = link.getBoundingClientRect();
      if (
        shown !== undefined &&
        box.height > 0 &&
        box.bottom > shown.top &&
        box.top < shown.bottom
      ) {
        covers[link.getAttribute("href") ?? ""] = box.top;
      }
    }
    return {
      covers,
      emptyTitle: tabPage
        ?.querySelector("[data-slot='empty-title']")
        ?.getBoundingClientRect().top,
      role: tabPage?.dataset.pagerPage,
      isMoving:
        document.querySelector("[data-swiping]") !== null ||
        (track?.getAnimations().length ?? 0) > 0,
    };
  };
  const eachFrame = (): void => {
    if (!isRecording) {
      return;
    }
    recording.frames.push(frameNow());
    requestAnimationFrame(eachFrame);
  };
  window.addEventListener(
    "pointerup",
    () => {
      recording.lifted ??= recording.frames.length;
    },
    { capture: true },
  );
  window.__omnileafPagerFrames = recording;
  window.__omnileafStopPagerFrames = () => {
    isRecording = false;
  };
  requestAnimationFrame(eachFrame);
}

function recordingOf(page: Page): Promise<Recording> {
  return page.evaluate(() => {
    const recording = window.__omnileafPagerFrames;
    if (recording === undefined) {
      throw new Error("no frames are being recorded");
    }
    return recording;
  });
}

function isQuiet(frames: readonly PageFrame[]): boolean {
  const last = frames.slice(-QUIET_FRAMES);
  const [first] = last;
  return (
    last.length === QUIET_FRAMES &&
    first !== undefined &&
    last.every(
      (frame) =>
        !frame.isMoving && JSON.stringify(frame) === JSON.stringify(first),
    )
  );
}

async function framesUntilQuiet(page: Page): Promise<Recording> {
  await expect
    .poll(async () => isQuiet((await recordingOf(page)).frames), {
      timeout: SETTLED_WITHIN_MS,
    })
    .toBe(true);
  await page.evaluate(() => {
    window.__omnileafStopPagerFrames?.();
  });
  return recordingOf(page);
}

function shiftBetween(from: PageFrame, to: PageFrame): number | undefined {
  if (from.emptyTitle !== undefined) {
    return to.emptyTitle === undefined
      ? undefined
      : to.emptyTitle - from.emptyTitle;
  }
  const shifts = Object.entries(from.covers).flatMap(([href, top]) => {
    const now = to.covers[href];
    return now === undefined ? [] : [now - top];
  });
  return shifts.length === 0
    ? undefined
    : shifts.reduce((far, shift) =>
        Math.abs(shift) > Math.abs(far) ? shift : far,
      );
}

interface Jump {
  readonly frame: number;
  readonly shift: number | "gone";
}

function jumpsAfter(from: PageFrame, frames: readonly PageFrame[]): Jump[] {
  return frames.flatMap<Jump>((frame, at) => {
    const shift = shiftBetween(from, frame);
    if (shift === undefined) {
      return [{ frame: at, shift: "gone" as const }];
    }
    return Math.abs(shift) > STILL_PX ? [{ frame: at, shift }] : [];
  });
}

function lastDraggedFrame({ frames, lifted }: Recording): PageFrame {
  const frame = lifted === undefined ? undefined : frames[lifted - 1];
  if (frame === undefined) {
    throw new Error("no frame was drawn while the finger was down");
  }
  if (
    Object.keys(frame.covers).length === 0 &&
    frame.emptyTitle === undefined
  ) {
    throw new Error("the arriving page drew nothing while it was dragged");
  }
  return frame;
}

function framesAfterLifting({ frames, lifted }: Recording): PageFrame[] {
  return frames.slice(lifted);
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Finger {
  readonly slide: (by: number) => Promise<void>;
  readonly lift: () => Promise<void>;
}

async function cdpFinger(page: Page, start: Point): Promise<Finger> {
  const session: CDPSession = await page.context().newCDPSession(page);
  let reached = 0;
  const at = () => ({ id: FINGER_ID, x: start.x + reached, y: start.y });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at()],
  });
  return {
    slide: async (by) => {
      const from = reached;
      for (let step = 1; step <= FINGER_STEPS; step += 1) {
        reached = from + (by * step) / FINGER_STEPS;
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [at()],
        });
      }
    },
    lift: async () => {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await session.detach();
    },
  };
}

async function dispatchedFinger(page: Page, start: Point): Promise<Finger> {
  const target = (
    await page.evaluateHandle(
      ({ x, y }) => document.elementFromPoint(x, y),
      start,
    )
  ).asElement();
  if (target === null) {
    throw new Error("nothing is drawn under the finger");
  }
  let reached = 0;
  const send = (type: string) =>
    target.dispatchEvent(type, {
      ...TOUCH,
      clientX: start.x + reached,
      clientY: start.y,
    });
  await send("pointerdown");
  return {
    slide: async (by) => {
      const from = reached;
      for (let step = 1; step <= FINGER_STEPS; step += 1) {
        reached = from + (by * step) / FINGER_STEPS;
        await send("pointermove");
      }
    },
    lift: () => send("pointerup"),
  };
}

async function spotClearOfControls(page: Page): Promise<Point> {
  return page.getByRole("main").evaluate((main, clearOfEdges) => {
    const shown = main.getBoundingClientRect();
    for (
      let y = shown.bottom - clearOfEdges;
      y > shown.top + shown.height / 3;
      y -= clearOfEdges / 4
    ) {
      for (
        let x = shown.left + clearOfEdges;
        x < shown.right - clearOfEdges;
        x += 1
      ) {
        const under = document.elementFromPoint(x, y);
        if (
          under?.closest("[data-pager-page='chosen']") !== null &&
          under?.closest("a, button, [role='checkbox']") === null
        ) {
          return { x, y };
        }
      }
    }
    throw new Error("every spot on the page is a control");
  }, EDGE_CLEARANCE_PX);
}

async function fingerDown(page: Page, browserName: string): Promise<Finger> {
  const start = await spotClearOfControls(page);
  return browserName === "chromium"
    ? cdpFinger(page, start)
    : dispatchedFinger(page, start);
}

async function drewTwoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((drawn) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            drawn();
          });
        });
      }),
  );
}

interface Swipe {
  readonly arriving: string;
  readonly by: number;
  readonly lands: string;
}

async function swipeRecording(
  page: Page,
  browserName: string,
  { arriving, by, lands }: Swipe,
): Promise<Recording> {
  await page.evaluate(recordFramesOf, arriving);
  const finger = await fingerDown(page, browserName);
  await finger.slide(by);
  await expect(
    page
      .locator(`[data-tab-page="${arriving}"]`)
      .locator("a[href^='/series/'], [data-slot='empty-title']")
      .first(),
  ).toBeAttached();
  await drewTwoFrames(page);
  reads.isHolding = true;
  await finger.lift();
  await expectChosen(page, lands);
  await expect(page.locator("[data-swiping]")).toHaveCount(0);
  for (let frame = 0; frame < FRAMES_WHILE_HELD; frame += 1) {
    await drewTwoFrames(page);
  }
  releaseEvery(reads);
  return framesUntilQuiet(page);
}

async function expectChosen(page: Page, name: string): Promise<void> {
  await expect(
    page
      .getByRole("tablist", { name: "Categories" })
      .getByRole("tab", { name }),
  ).toHaveAttribute("aria-selected", "true");
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
}

async function chooseTab(page: Page, name: string): Promise<void> {
  await page
    .getByRole("tablist", { name: "Categories" })
    .getByRole("tab", { name })
    .click();
  await expectChosen(page, name);
}

async function scrollLibraryTo(page: Page, top: number): Promise<void> {
  await page.getByRole("main").evaluate((main, to) => {
    main.scrollTo({ top: to });
  }, top);
  await expect
    .poll(() => page.getByRole("main").evaluate((main) => main.scrollTop))
    .toBeGreaterThan(0);
}

function expectLandedWhereDrawn(recording: Recording): void {
  expect(
    jumpsAfter(lastDraggedFrame(recording), framesAfterLifting(recording)),
  ).toEqual([]);
}

function skipUnlessPhone(page: Page, hasTouch: boolean | undefined): void {
  test.skip(hasTouch !== true, "a finger swipes");
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "only phones draw the page beside",
  );
}

test.beforeEach(() => {
  releaseEvery(reads);
});

const LONG_THEN_EMPTY: Library = {
  all: sampleSeries(200),
  manga: [],
  comics: sampleSeries(5, 201),
};
const BOTH_LONG: Library = {
  all: sampleSeries(200),
  manga: sampleSeries(200, 1001),
  comics: sampleSeries(5, 201),
};
const FILLED_FILLED_EMPTY: Library = {
  all: sampleSeries(12),
  manga: sampleSeries(5, 101),
  comics: [],
};

test.describe("landing a swipe between category tabs on a phone", () => {
  test.describe("from a long list scrolled down to an empty tab", () => {
    test.use({
      backend: backendWith(LONG_THEN_EMPTY, { showsContinueRow: false }),
    });

    test("draws the empty tab's message where it lands, and the list where it was left on the way back", async ({
      page,
      browserName,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await scrollLibraryTo(page, SCROLLED_PX);

      const toEmpty = await swipeRecording(page, browserName, {
        arriving: "manga",
        by: -SWIPE_PX,
        lands: "Manga",
      });
      const back = await swipeRecording(page, browserName, {
        arriving: "all",
        by: SWIPE_PX,
        lands: "All",
      });

      expectLandedWhereDrawn(toEmpty);
      expectLandedWhereDrawn(back);
    });

    test("returns the scrolled list exactly as it was after a cancelled swipe", async ({
      page,
      browserName,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await scrollLibraryTo(page, SCROLLED_PX);
      await page.evaluate(recordFramesOf, "all");
      const finger = await fingerDown(page, browserName);

      await finger.slide(-SHORT_DRAG_PX);
      await page.waitForTimeout(RESTING_MS);
      await finger.lift();
      const recording = await framesUntilQuiet(page);

      await expectChosen(page, "All");
      const [before] = recording.frames;
      if (before === undefined) {
        throw new Error("no frame was drawn before the drag");
      }
      expect(jumpsAfter(before, recording.frames)).toEqual([]);
    });
  });

  test.describe("from a list at the top to one with a kept place", () => {
    test.use({ backend: backendWith(BOTH_LONG, { showsContinueRow: false }) });

    for (const { leftAt, where } of [
      { leftAt: 0, where: "at the top" },
      { leftAt: SCROLLED_A_LITTLE_PX, where: "scrolled a little" },
    ]) {
      test(`draws the arriving list at its kept place beside one ${where}`, async ({
        page,
        browserName,
      }, testInfo) => {
        skipUnlessPhone(page, testInfo.project.use.hasTouch);
        await openLibrary(page);
        await scrollLibraryTo(page, SCROLLED_PX);
        const away = await swipeRecording(page, browserName, {
          arriving: "manga",
          by: -SWIPE_PX,
          lands: "Manga",
        });
        if (leftAt > 0) {
          await scrollLibraryTo(page, leftAt);
        }

        const back = await swipeRecording(page, browserName, {
          arriving: "all",
          by: SWIPE_PX,
          lands: "All",
        });

        expectLandedWhereDrawn(away);
        expectLandedWhereDrawn(back);
      });
    }
  });

  test.describe("with the Continue reading row on", () => {
    test.use({
      backend: backendWith(FILLED_FILLED_EMPTY, { showsContinueRow: true }),
    });

    test("lands from one filled tab on the next without a shift", async ({
      page,
      browserName,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);

      const recording = await swipeRecording(page, browserName, {
        arriving: "manga",
        by: -SWIPE_PX,
        lands: "Manga",
      });

      expectLandedWhereDrawn(recording);
    });

    test("lands from a filled tab on an empty one and back without a shift", async ({
      page,
      browserName,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await chooseTab(page, "Manga");
      await expect(
        page.getByRole("region", { name: "Continue reading" }),
      ).toBeVisible();

      const toEmpty = await swipeRecording(page, browserName, {
        arriving: "comics",
        by: -SWIPE_PX,
        lands: "Comics",
      });
      const back = await swipeRecording(page, browserName, {
        arriving: "manga",
        by: SWIPE_PX,
        lands: "Manga",
      });

      expectLandedWhereDrawn(toEmpty);
      expectLandedWhereDrawn(back);
    });
  });

  test.describe("with Remove animations on", () => {
    let reducedMotions: FakeChannel<boolean> | undefined;

    test.use({
      backend: backendWith(LONG_THEN_EMPTY, {
        showsContinueRow: true,
        reducedMotions: (channel) => {
          reducedMotions = channel;
        },
      }),
    });

    test("switches to the empty tab with its message where it was drawn, and back", async ({
      page,
      browserName,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await expect.poll(() => reducedMotions).toBeDefined();
      await reducedMotions?.send(true);
      await scrollLibraryTo(page, SCROLLED_PX);

      const toEmpty = await swipeRecording(page, browserName, {
        arriving: "manga",
        by: -SWIPE_PX,
        lands: "Manga",
      });
      const back = await swipeRecording(page, browserName, {
        arriving: "all",
        by: SWIPE_PX,
        lands: "All",
      });

      expectLandedWhereDrawn(toEmpty);
      expectLandedWhereDrawn(back);
    });
  });
});
