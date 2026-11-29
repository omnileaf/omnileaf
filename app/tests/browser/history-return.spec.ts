import type { Page } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { expect, test } from "./fixtures.ts";
import { entry, type WireEntry } from "./history-entries.ts";
import { sampleLibraryOn } from "./screens.ts";

const SESSIONS_PER_PAGE = 50;
const HOURS_BETWEEN_SESSIONS = 7;
const HOUR_MS = 3_600_000;
const LAST_SESSION_AT = Date.UTC(2026, 9, 8, 21);
const OPENED_SESSION = 30;
const OPENED_SERIES = 4;
const OPENED_BOOK = sampleBookId(OPENED_SERIES, 3);
const SCROLLED_TO_THE_OPENED_ROW_PX = 120;
const QUIET_FRAMES = 20;
const LONGEST_RETURN_MS = 10_000;

interface HistoryFrame {
  readonly isHistory: boolean;
  readonly isLoading: boolean;
  readonly rows: number;
  readonly scrollTop: number;
}

declare global {
  interface Window {
    __omnileafHistoryFrames?: HistoryFrame[];
  }
}

function sessionOf(index: number): WireEntry {
  const startedAt = new Date(
    LAST_SESSION_AT - index * HOURS_BETWEEN_SESSIONS * HOUR_MS,
  ).toISOString();
  const shown = entry(index + 1, startedAt, {
    state: "page",
    page: 3,
    pageCount: 24,
  });
  return index === OPENED_SESSION
    ? { ...shown, book: OPENED_BOOK, series: sampleSeriesId(OPENED_SERIES) }
    : shown;
}

const SESSIONS = Array.from({ length: SESSIONS_PER_PAGE }, (_, index) =>
  sessionOf(index),
);

test.use({
  backend: {
    ...sampleLibraryOn("linux"),
    readingHistory: () => ({ entries: SESSIONS, next: null }),
  },
});

function main(page: Page) {
  return page.locator("main");
}

async function scrollToTheOpenedRow(page: Page): Promise<number> {
  const row = page.locator(`a[data-history-book="${OPENED_BOOK}"]`);
  await expect(page.locator("a[data-history-book]")).toHaveCount(
    SESSIONS_PER_PAGE,
  );
  return row.evaluate((link, above) => {
    const screen = link.closest("main");
    if (screen === null) {
      throw new Error("the row is not on a screen");
    }
    screen.scrollTop +=
      link.getBoundingClientRect().top -
      screen.getBoundingClientRect().top -
      above;
    return screen.scrollTop;
  }, SCROLLED_TO_THE_OPENED_ROW_PX);
}

async function followInApp(page: Page, href: string): Promise<void> {
  await page.evaluate((to) => {
    const link = document.createElement("a");
    link.href = to;
    document.querySelector("main")?.append(link);
    link.click();
  }, href);
  await expect(page).toHaveURL(href);
}

async function recordFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frames: HistoryFrame[] = [];
    window.__omnileafHistoryFrames = frames;
    const eachFrame = (): void => {
      const screen = document.querySelector("main");
      frames.push({
        isHistory:
          location.pathname === "/history" &&
          screen?.querySelector("h1")?.textContent.trim() === "History",
        isLoading:
          screen?.querySelector(
            "[role='status'][aria-label='Loading History']",
          ) instanceof HTMLElement,
        rows: screen?.querySelectorAll("a[data-history-book]").length ?? 0,
        scrollTop: screen?.scrollTop ?? 0,
      });
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
  });
}

async function framesBackOnHistory(page: Page): Promise<HistoryFrame[]> {
  await expect
    .poll(
      () =>
        page.evaluate((quiet) => {
          const frames = window.__omnileafHistoryFrames ?? [];
          const last = frames.slice(-quiet);
          return (
            last.length === quiet &&
            last.every(
              (frame) =>
                frame.isHistory &&
                JSON.stringify(frame) === JSON.stringify(last[0]),
            )
          );
        }, QUIET_FRAMES),
      { timeout: LONGEST_RETURN_MS },
    )
    .toBe(true);
  const frames = await page.evaluate(
    () => window.__omnileafHistoryFrames ?? [],
  );
  return frames.slice(frames.findIndex((frame) => frame.isHistory));
}

const READER = `/read/${OPENED_BOOK}`;

test(
  "shows every row of History at once, at the place it was left, going back from the reader",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto("/history");
    const leftAt = await scrollToTheOpenedRow(page);
    await followInApp(page, READER);
    await recordFrames(page);

    await page.goBack();

    const frames = await framesBackOnHistory(page);
    await expect(main(page)).toBeVisible();
    const drawn = frames.slice(frames.findIndex(({ rows }) => rows > 0));
    expect(drawn.map(({ rows, scrollTop }) => [rows, scrollTop])).toEqual(
      drawn.map(() => [SESSIONS_PER_PAGE, leftAt]),
    );
    expect(
      frames.filter(({ rows, isLoading }) => rows === 0 && !isLoading),
    ).toEqual([]);
  },
);
