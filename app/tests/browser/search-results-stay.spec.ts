import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { typeWhereItIs } from "./search-typing.ts";
import { sampleSeries } from "./series-catalog.ts";

const WORD = "sample";
const LONG_WORD = "s";
const LONG_NEXT_WORD = "sa";
const FOUND = sampleSeries(4);
const LONG_LIST = sampleSeries(40);
const NOTHING = "samplez";
const PANE = "[data-search-results-pane]";
const CHAPTER = "Arrival";

interface PaneFrame {
  readonly results: number;
  readonly chapters: number;
  readonly opacity: number;
  readonly heading: string;
}

declare global {
  interface Window {
    __paneFrames?: PaneFrame[];
  }
}

let series: HeldReads;
let chapterReads: HeldReads;
let asked: string[];
let findsLongLists: boolean;

function foundBy(text: string) {
  if (findsLongLists) {
    return text === LONG_WORD ? LONG_LIST : LONG_LIST.toReversed();
  }
  return WORD.startsWith(text) ? FOUND : [];
}

const CHAPTER_HIT = {
  series: FOUND[0]?.id ?? "",
  seriesNumber: 1,
  seriesTitle: "Sample Series 0001",
  book: "0190a3e4-0000-8000-8000-000000000001",
  position: 1,
  title: `${CHAPTER} chapter`,
  matchedIn: "fileName" as const,
  volume: null,
  file: { kind: "present" as const },
  cover: null,
  isAdult: false,
};

test.use({
  platform: async ({ isMobile, browserName }, use) => {
    await use(
      isMobile ? (browserName === "webkit" ? "ios" : "android") : "macos",
    );
  },
  backend: {
    ...DEFAULT_BACKEND,
    librarySearch: async (_after, search) => {
      asked.push(search.text);
      await answerOnceReleased(series);
      return { series: foundByTitle(foundBy(search.text)), next: null };
    },
    librarySearchCount: (search) => foundBy(search.text).length,
    librarySearchChapters: async (search) => {
      await answerOnceReleased(chapterReads);
      const hits = WORD.startsWith(search.text) ? [CHAPTER_HIT] : [];
      return { hits, next: null, count: hits.length };
    },
  },
});

test.beforeEach(() => {
  series = { isHolding: false, waiting: [] };
  chapterReads = { isHolding: false, waiting: [] };
  asked = [];
  findsLongLists = false;
});

function field(page: Page): Locator {
  return page.getByLabel("Search your library");
}

function results(page: Page): Locator {
  return page.locator(`${PANE} [aria-posinset]`);
}

async function recordPane(page: Page): Promise<void> {
  await page.evaluate((selector) => {
    const frames: PaneFrame[] = [];
    window.__paneFrames = frames;
    const eachFrame = (): void => {
      const pane = document.querySelector(selector);
      frames.push({
        results: pane?.querySelectorAll("[aria-posinset]").length ?? 0,
        chapters: pane?.querySelectorAll("a[href^='/read/']").length ?? 0,
        opacity: pane === null ? 0 : Number(getComputedStyle(pane).opacity),
        heading: pane?.querySelector("h2")?.textContent.trim() ?? "",
      });
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
  }, PANE);
}

function framesOf(page: Page): Promise<PaneFrame[]> {
  return page.evaluate(() => window.__paneFrames ?? []);
}

async function openWithResults(page: Page, text: string): Promise<void> {
  await page.goto("/search");
  await field(page).fill(text);
  await expect(results(page).first()).toBeVisible();
  await expect(page.locator(PANE)).toHaveCSS("opacity", "1");
}

test("keeps the list whole on every frame while a word is typed letter by letter", async ({
  page,
}) => {
  await openWithResults(page, WORD.slice(0, 1));
  await expect(page.locator(PANE)).toContainText("4");
  await framesPassed(page);
  const [settled] = await page.evaluate((selector) => {
    const pane = document.querySelector(selector);
    return [pane?.querySelectorAll("a[href^='/read/']").length ?? 0];
  }, PANE);
  await recordPane(page);

  for (const letter of WORD.slice(1)) {
    series.isHolding = true;
    chapterReads.isHolding = true;
    await field(page).press("End");
    await field(page).pressSequentially(letter);
    await expect.poll(() => asked.at(-1)).toBe(await field(page).inputValue());
    await framesPassed(page);
    releaseEvery(series);
    await framesPassed(page);
    releaseEvery(chapterReads);
    await framesPassed(page);
  }

  const frames = await framesOf(page);
  expect(frames.length).toBeGreaterThan(WORD.length);
  expect(
    frames.filter(
      ({ results: listed, chapters, opacity }) =>
        listed !== FOUND.length || chapters !== settled || opacity < 1,
    ),
  ).toEqual([]);
  expect(new Set(frames.map(({ heading }) => heading)).size).toBe(1);
});

test("drops the results kept from the search before as soon as nothing matches", async ({
  page,
}) => {
  await openWithResults(page, WORD);
  series.isHolding = true;

  await field(page).fill(NOTHING);
  await expect.poll(() => asked).toContain(NOTHING);
  await expect(results(page)).toHaveCount(FOUND.length);
  releaseEvery(series);

  await expect(
    page.getByRole("heading", { name: `Nothing matches “${NOTHING}”` }),
  ).toBeVisible();
  await expect(results(page)).toHaveCount(0);
});

test("shows nothing from the last search once the field was cleared", async ({
  page,
}) => {
  await openWithResults(page, WORD);
  await field(page).fill("");
  await expect(page.locator(PANE)).toHaveCount(0);
  series.isHolding = true;

  await field(page).fill(WORD.slice(0, 2));

  await expect.poll(() => asked).toContain(WORD.slice(0, 2));
  await framesPassed(page);
  await expect(page.locator(PANE)).toHaveCount(0);
  releaseEvery(series);
  await expect(results(page)).toHaveCount(FOUND.length);
});

test(
  "starts the new results from their top after the list before was scrolled",
  { tag: "@native" },
  async ({ page }) => {
    findsLongLists = true;
    await openWithResults(page, LONG_WORD);
    const main = page.getByRole("main");
    await expect
      .poll(() =>
        main.evaluate((scroller) => {
          scroller.scrollTop = 300;
          return scroller.scrollTop;
        }),
      )
      .toBeGreaterThan(0);

    await typeWhereItIs(field(page), LONG_NEXT_WORD);

    await expect(page.locator(`${PANE} [aria-posinset='1']`)).toContainText(
      LONG_LIST.at(-1)?.title ?? "",
    );
    await expect
      .poll(() => main.evaluate(({ scrollTop }) => scrollTop))
      .toBe(0);
  },
);

test("opens a result kept from the search before when it is pressed", async ({
  page,
  platform,
}) => {
  test.skip(platform === "macos", "a press selects on a Mac");
  await openWithResults(page, WORD.slice(0, 5));
  series.isHolding = true;
  await field(page).fill(WORD);
  await expect.poll(() => asked).toContain(WORD);

  await results(page).first().click();

  await expect(page).toHaveURL(new RegExp(`/series/${FOUND[0]?.id ?? ""}$`));
});
