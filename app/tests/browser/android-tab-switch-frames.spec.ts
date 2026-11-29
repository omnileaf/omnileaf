import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { entry, seriesTitle } from "./history-entries.ts";
import { slowTheCpu, touch } from "./library-frames.ts";
import { sampleSeries } from "./series-catalog.ts";

const SERIES = 50;
const SESSIONS_PER_PAGE = 50;
const HOURS_BETWEEN_SESSIONS = 7;
const HOUR_MS = 3_600_000;
const LAST_SESSION_AT = Date.UTC(2026, 9, 8, 21);
const MOTION_MS = 300;
const FRAME_MS = 1000 / 60;
const DROPPED_FRAME_MS = FRAME_MS * 1.5;
const MOST_DROPPED_FRAMES_IN_THE_MOTION = 2;

interface TabSwitchFrames {
  readonly tappedAt: number;
  readonly frames: readonly number[];
  readonly longTasks: readonly {
    readonly start: number;
    readonly end: number;
  }[];
  readonly pageArrivedAt: number | undefined;
  readonly motionStartedAt: number | undefined;
}

interface TabToTap {
  readonly tab: string;
  readonly label: string;
}

declare global {
  interface Window {
    __omnileafTabSwitch?: TabSwitchFrames;
  }
}

const SESSIONS = Array.from({ length: SESSIONS_PER_PAGE }, (_, index) =>
  entry(
    index + 1,
    new Date(
      LAST_SESSION_AT - index * HOURS_BETWEEN_SESSIONS * HOUR_MS,
    ).toISOString(),
    { state: "page", page: 3, pageCount: 24 },
  ),
);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: sampleSeries(SERIES), next: null }),
    librarySeriesCount: () => SERIES,
    readingHistory: () => ({ entries: SESSIONS, next: null }),
  },
});

function recordTheTabSwitch({ tab, label }: TabToTap): void {
  const recorded = {
    tappedAt: Number.NaN,
    frames: [] as number[],
    longTasks: [] as { start: number; end: number }[],
    pageArrivedAt: undefined as number | undefined,
    motionStartedAt: undefined as number | undefined,
  };
  window.__omnileafTabSwitch = recorded;
  new PerformanceObserver((list) => {
    for (const task of list.getEntries()) {
      recorded.longTasks.push({
        start: task.startTime,
        end: task.startTime + task.duration,
      });
    }
  }).observe({ type: "longtask" });
  document.addEventListener(
    "touchstart",
    (event) => {
      recorded.tappedAt = event.timeStamp;
    },
    { capture: true, once: true },
  );
  new MutationObserver((_, observer) => {
    if (document.querySelector("main h1")?.textContent.trim() === label) {
      recorded.pageArrivedAt = performance.now();
      observer.disconnect();
    }
  }).observe(document, { childList: true, subtree: true });
  const pill = document.querySelector(
    `[data-tab="${tab}"] [data-slot="navigation-pill"]`,
  );
  const isMoving = (): boolean =>
    pill?.getAnimations().some((motion) => motion instanceof CSSAnimation) ===
    true;
  const eachFrame = (now: number): void => {
    recorded.frames.push(now);
    if (recorded.motionStartedAt === undefined && isMoving()) {
      recorded.motionStartedAt = now;
    }
    requestAnimationFrame(eachFrame);
  };
  requestAnimationFrame(eachFrame);
}

function framesDroppedBetween(
  frames: readonly number[],
  from: number,
  to: number,
): number {
  const shown = frames.filter((at) => at >= from && at <= to);
  return shown
    .slice(1)
    .map((at, index) => at - (shown[index] ?? at))
    .filter((gap) => gap > DROPPED_FRAME_MS)
    .reduce((dropped, gap) => dropped + Math.round(gap / FRAME_MS) - 1, 0);
}

async function tapTheTabSlowly(
  page: Page,
  { tab, label }: TabToTap,
): Promise<TabSwitchFrames> {
  await page.evaluate(recordTheTabSwitch, { tab, label });
  const session = await slowTheCpu(page);
  await touch(
    session,
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: label }),
  );
  await expect
    .poll(() =>
      page.evaluate((motionMs) => {
        const recorded = window.__omnileafTabSwitch;
        const startedAt = recorded?.motionStartedAt;
        return (
          startedAt !== undefined &&
          (recorded?.frames.at(-1) ?? 0) > startedAt + motionMs
        );
      }, MOTION_MS),
    )
    .toBe(true);
  const recorded = await page.evaluate(() => window.__omnileafTabSwitch);
  if (recorded?.motionStartedAt === undefined) {
    throw new Error("the tab never moved");
  }
  return recorded;
}

for (const { tab, label, arrived } of [
  { tab: "history", label: "History", arrived: seriesTitle(SESSIONS_PER_PAGE) },
  { tab: "browse", label: "Browse", arrived: "Nothing to browse yet" },
]) {
  test.describe(
    `switching to ${label} on an Android phone with the processor slowed`,
    { tag: "@native" },
    () => {
      test.beforeEach(async ({ page, platform }) => {
        test.skip(platform !== "android", "Android's navigation bar");
        await page.goto("/");
        await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
        await settle(page.getByRole("navigation", { name: "Main" }));
      });

      test("keeps drawing frames from the tap through the tab's motion", async ({
        page,
      }) => {
        const switched = await tapTheTabSlowly(page, { tab, label });

        await expect(page.getByText(arrived).first()).toBeAttached();
        const { tappedAt, frames, longTasks, pageArrivedAt, motionStartedAt } =
          switched;
        const motionEndsAt = (motionStartedAt ?? 0) + MOTION_MS;
        const firstFrame = frames.find((at) => at >= tappedAt) ?? tappedAt;
        const tasks = longTasks.filter(
          ({ start, end }) => end >= tappedAt && start <= motionEndsAt,
        );
        const described = JSON.stringify({
          firstFrameMs: firstFrame - tappedAt,
          pageArrivesMs: (pageArrivedAt ?? 0) - tappedAt,
          motionStartsMs: (motionStartedAt ?? 0) - tappedAt,
          longTasks: tasks.map(({ start, end }) => [
            Math.round(start - tappedAt),
            Math.round(end - start),
          ]),
        });
        expect(
          tasks.filter(({ start }) => start < firstFrame),
          described,
        ).toEqual([]);
        expect(
          tasks.filter(({ start }) => start > (pageArrivedAt ?? tappedAt)),
          described,
        ).toEqual([]);
        expect(
          framesDroppedBetween(frames, motionStartedAt ?? 0, motionEndsAt),
          described,
        ).toBeLessThanOrEqual(MOST_DROPPED_FRAMES_IN_THE_MOTION);
      });
    },
  );
}
