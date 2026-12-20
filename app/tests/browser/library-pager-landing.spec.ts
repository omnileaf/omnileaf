import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryCategory,
  type Platform,
} from "../../src/lib/ipc/bindings.ts";
import {
  commandsAsked,
  emitFakeEvent,
  type FakeBackend,
  type FakeChannel,
} from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  skipUnlessPhone,
  test,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { entry } from "./history-entries.ts";
import { untilSettled } from "./library-frames.ts";
import {
  chosenTab,
  expectChosen,
  openLibrary,
  scrolledBy,
  scrollTo,
} from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { type Finger, fingerOn, type Point } from "./touch-finger.ts";

const CATEGORIES = [
  { id: "manga", name: "Manga" },
  { id: "comics", name: "Comics" },
] as LibraryCategory[];
const SWIPE_PX = 200;
const SHORT_DRAG_PX = 40;
const FINGER_STEPS = 6;
const RESTING_MS = 150;
const SCROLLED_PX = 1500;
const DEEPLY_SCROLLED_PX = 4500;
const SCROLLED_A_LITTLE_PX = 40;
const STILL_PX = 1;
const FRAMES_WHILE_HELD = 10;
const EDGE_CLEARANCE_PX = 32;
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
  readonly loadingTop: number | undefined;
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
      loadingTop: (tabPage ?? main)
        ?.querySelector('[role="status"][aria-label="Loading your library"]')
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

function isStillAs(frame: PageFrame, first: PageFrame): boolean {
  return !frame.isMoving && JSON.stringify(frame) === JSON.stringify(first);
}

async function framesUntilQuiet(page: Page): Promise<Recording> {
  await untilSettled(
    page,
    async () => (await recordingOf(page)).frames,
    isStillAs,
  );
  return stopRecording(page);
}

async function stopRecording(page: Page): Promise<Recording> {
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
  if (from.loadingTop !== undefined) {
    return to.loadingTop === undefined
      ? undefined
      : to.loadingTop - from.loadingTop;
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

function lastDraggedFrame(recording: Recording): PageFrame {
  const frame = lastHeldFrame(recording);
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

function lastHeldFrame({ frames, lifted }: Recording): PageFrame | undefined {
  return lifted === undefined ? undefined : frames[lifted - 1];
}

function framesAfterLifting({ frames, lifted }: Recording): PageFrame[] {
  return frames.slice(lifted);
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
  return fingerOn(page, browserName, await spotClearOfControls(page), {
    steps: FINGER_STEPS,
  });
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
  readonly waitsForContent?: boolean;
}

async function swipeRecording(
  page: Page,
  browserName: string,
  { arriving, by, lands, waitsForContent = true }: Swipe,
): Promise<Recording> {
  await page.evaluate(recordFramesOf, arriving);
  const finger = await fingerDown(page, browserName);
  await finger.to(by);
  const arrivingPage = page.locator(`[data-tab-page="${arriving}"]`);
  if (waitsForContent) {
    await expect(
      arrivingPage
        .locator("a[href^='/series/'], [data-slot='empty-title']")
        .first(),
    ).toBeAttached();
  } else {
    await expect(arrivingPage).toBeVisible();
  }
  await drewTwoFrames(page);
  reads.isHolding = true;
  await finger.release();
  await expectChosen(page, lands);
  await expect(page.locator("[data-swiping]")).toHaveCount(0);
  for (let frame = 0; frame < FRAMES_WHILE_HELD; frame += 1) {
    await drewTwoFrames(page);
  }
  releaseEvery(reads);
  return framesUntilQuiet(page);
}

async function chooseTab(page: Page, name: string): Promise<void> {
  await chosenTab(page, name).click();
  await expectChosen(page, name);
}

async function seriesDrawnAcrossTheView(page: Page): Promise<boolean> {
  return page.getByRole("main").evaluate((main) => {
    const shown = main.getBoundingClientRect();
    const drawn = [
      ...main.querySelectorAll<HTMLElement>(
        "[data-pager-page='chosen'] [aria-posinset]",
      ),
    ];
    const first = drawn.at(0);
    const last = drawn.at(-1);
    if (first === undefined || last === undefined) {
      return false;
    }
    const reachesTop =
      first.getAttribute("aria-posinset") === "1" ||
      first.getBoundingClientRect().top <= shown.top;
    const reachesBottom =
      last.getAttribute("aria-posinset") ===
        last.getAttribute("aria-setsize") ||
      last.getBoundingClientRect().bottom >= shown.bottom;
    return reachesTop && reachesBottom;
  });
}

async function scrollLibraryTo(page: Page, top: number): Promise<void> {
  await scrollTo(page, top);
  await expect.poll(() => scrolledBy(page)).toBeGreaterThan(0);
  await expect.poll(() => seriesDrawnAcrossTheView(page)).toBe(true);
}

async function scrollDeeper(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .getByRole("main")
        .evaluate((main) => main.scrollHeight - main.clientHeight),
    )
    .toBeGreaterThanOrEqual(DEEPLY_SCROLLED_PX);
  await scrollTo(page, DEEPLY_SCROLLED_PX);
  await expect.poll(() => scrolledBy(page)).toBe(DEEPLY_SCROLLED_PX);
}

function expectLandedWhereDrawn(recording: Recording): void {
  expect(
    jumpsAfter(lastDraggedFrame(recording), framesAfterLifting(recording)),
  ).toEqual([]);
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

      await finger.to(-SHORT_DRAG_PX);
      await page.waitForTimeout(RESTING_MS);
      await finger.release();
      const recording = await framesUntilQuiet(page);

      await expectChosen(page, "All");
      const [before] = recording.frames;
      if (before === undefined) {
        throw new Error("no frame was drawn before the drag");
      }
      if (Object.keys(before.covers).length === 0) {
        throw new Error("the list drew no covers before the drag");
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

  test.describe("returning to a tab that lost series", () => {
    const library = { ...BOTH_LONG };
    test.use({ backend: backendWith(library, { showsContinueRow: false }) });

    for (const remaining of [5, 0]) {
      test(`lands where drawn after the tab shrinks to ${String(remaining)} series`, async ({
        page,
        browserName,
      }, testInfo) => {
        skipUnlessPhone(page, testInfo.project.use.hasTouch);
        library.manga = BOTH_LONG.manga;
        await openLibrary(page);
        await chooseTab(page, "Manga");
        await scrollTo(page, SCROLLED_PX);
        await expect.poll(() => scrolledBy(page)).toBe(SCROLLED_PX);
        await chooseTab(page, "All");

        library.manga = sampleSeries(remaining, 1001);
        await emitFakeEvent(page, "library-changed");
        const beside = page.locator('[data-tab-page="manga"]');
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        await drewTwoFrames(page);

        const back = await swipeRecording(page, browserName, {
          arriving: "manga",
          by: -SWIPE_PX,
          lands: "Manga",
          waitsForContent: remaining === 0,
        });

        expectLandedWhereDrawn(back);
        await expect(beside.locator("a[href^='/series/']")).toHaveCount(
          remaining,
        );
      });
    }
  });

  test.describe("returning to a tab while its series are loading", () => {
    const counts: HeldReads = { isHolding: false, waiting: [] };
    const backend = backendWith(BOTH_LONG, { showsContinueRow: false });

    test.use({
      backend: {
        ...backend,
        librarySeriesCount: async (filter) => {
          await answerOnceReleased(counts);
          return backend.librarySeriesCount(filter);
        },
      },
    });

    test("lands at the kept place after a fresh load with the count still pending", async ({
      page,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      await openLibrary(page);
      await scrollDeeper(page);
      await chooseTab(page, "Comics");
      const all = page.locator('[data-tab-page="all"]');
      await expect(all).toHaveCount(0);

      reads.isHolding = true;
      counts.isHolding = true;
      await chooseTab(page, "Manga");
      await expect.poll(() => counts.waiting.length).toBeGreaterThan(0);
      await chooseTab(page, "All");
      await expect(
        all.getByRole("status", { name: "Loading your library" }),
      ).toBeVisible();
      await drewTwoFrames(page);
      releaseEvery(reads);

      await expect(all).toBeVisible();
      await drewTwoFrames(page);
      await drewTwoFrames(page);
      releaseEvery(counts);

      await expect.poll(() => scrolledBy(page)).toBe(DEEPLY_SCROLLED_PX);
    });
  });

  test.describe("returning to a tab whose first batch is already visible", () => {
    const counts: HeldReads = { isHolding: false, waiting: [] };
    const moreSeries: HeldReads = { isHolding: false, waiting: [] };
    const backend = backendWith(BOTH_LONG, { showsContinueRow: false });
    test.use({
      backend: {
        ...backend,
        librarySeriesCount: async (filter) => {
          await answerOnceReleased(counts);
          return backend.librarySeriesCount(filter);
        },
        librarySeries: async (after, listing) => {
          if (after !== null) {
            await answerOnceReleased(moreSeries);
          }
          return backend.librarySeries(after, listing);
        },
      },
    });

    for (const scrollsWhileWaiting of [false, true]) {
      const outcome = scrollsWhileWaiting
        ? "lets a person scroll while waiting for the remaining series"
        : "restores the deeper place when the remaining series arrive";
      test(outcome, async ({ page, browserName }, testInfo) => {
        skipUnlessPhone(page, testInfo.project.use.hasTouch);
        releaseEvery(counts);
        releaseEvery(moreSeries);
        await openLibrary(page);
        await scrollDeeper(page);
        await chooseTab(page, "Comics");
        const all = page.locator('[data-tab-page="all"]');
        await expect(all).toHaveCount(0);
        counts.isHolding = true;
        moreSeries.isHolding = true;
        await chooseTab(page, "Manga");
        await expect.poll(() => counts.waiting.length).toBeGreaterThan(0);
        await expect(all.locator("a[href^='/series/']").first()).toBeAttached();

        const finger = await fingerDown(page, browserName);
        await finger.to(SWIPE_PX);
        await drewTwoFrames(page);
        await finger.release();
        await expectChosen(page, "All");
        await expect.poll(() => moreSeries.waiting.length).toBeGreaterThan(0);
        if (scrollsWhileWaiting) {
          await page.getByRole("main").dispatchEvent("wheel");
          await scrollTo(page, 0);
        }
        releaseEvery(counts);
        releaseEvery(moreSeries);

        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        await drewTwoFrames(page);
        await expect
          .poll(() => scrolledBy(page))
          .toBe(scrollsWhileWaiting ? 0 : DEEPLY_SCROLLED_PX);
      });
    }
  });

  test.describe("with a missing folder card above the pager", () => {
    const firstManga: HeldReads = { isHolding: false, waiting: [] };
    const backend = backendWith(BOTH_LONG, { showsContinueRow: false });
    test.use({
      backend: {
        ...backend,
        categorySeries: async (category, after, listing) => {
          if (category === "manga" && after === null) {
            await answerOnceReleased(firstManga);
          }
          return backend.categorySeries(category, after, listing);
        },
        missingLibraryFolders: () => [
          {
            folder: {
              id: "5a4d1e00-0000-4000-8002-000000000002",
              kind: "linked",
              name: "Spare Books",
              location: "/media/Spare Books",
              isAvailable: false,
            },
            problem: { kind: "missing" },
            hiddenSeries: 41,
            isShownAnyway: false,
          },
        ],
      },
    });

    test("draws the pending tab below the card at the same height through landing", async ({
      page,
      browserName,
    }, testInfo) => {
      skipUnlessPhone(page, testInfo.project.use.hasTouch);
      firstManga.isHolding = true;
      await openLibrary(page);
      await expect(page.getByText("Spare Books isn’t there")).toBeVisible();
      await expect.poll(() => firstManga.waiting.length).toBeGreaterThan(0);
      await page.evaluate(recordFramesOf, "manga");

      const finger = await fingerDown(page, browserName);
      await finger.to(-SWIPE_PX);
      await expect(
        page.locator(
          '[data-tab-page="manga"] [aria-label="Loading your library"]',
        ),
      ).toBeVisible();
      await drewTwoFrames(page);
      await finger.release();
      await expectChosen(page, "Manga");
      await expect(
        page.getByRole("status", { name: "Loading your library" }),
      ).toBeVisible();
      for (let frame = 0; frame < FRAMES_WHILE_HELD; frame += 1) {
        await drewTwoFrames(page);
      }
      const recorded = await stopRecording(page);
      releaseEvery(firstManga);

      const held = lastHeldFrame(recorded);
      if (held?.loadingTop === undefined) {
        throw new Error("no skeleton was drawn while the finger was down");
      }
      expect(jumpsAfter(held, framesAfterLifting(recorded))).toEqual([]);
    });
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
