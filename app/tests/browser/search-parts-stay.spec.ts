import type { Locator, Page } from "@playwright/test";

import { refused } from "./failed-actions.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { typeWhereItIs } from "./search-typing.ts";
import { sampleSeries } from "./series-catalog.ts";

const PANE = "[data-search-results-pane]";
const FAILED = "Couldn’t search your library. Try again.";
const CATALOG = sampleSeries(40);
const TABLET_WIDE = { width: 700, height: 900 };

/** What each search finds, by the words typed. */
const FINDS: Readonly<
  Record<string, { series: number | "refused"; chapters: number }>
> = {
  "both parts": { series: 3, chapters: 2 },
  "series alone": { series: 3, chapters: 0 },
  "many series": { series: 40, chapters: 0 },
  "chapters alone": { series: 0, chapters: 2 },
  "many chapters": { series: 0, chapters: 40 },
  "other chapters": { series: 0, chapters: 39 },
  "refused series": { series: "refused", chapters: 2 },
  nothing: { series: 0, chapters: 0 },
};

let seriesReads: HeldReads;
let chapterReads: HeldReads;
let asked: string[];

function findsFor(text: string) {
  return FINDS[text] ?? { series: 0, chapters: 0 };
}

function chapterHit(words: string, position: number) {
  return {
    series: CATALOG[0]?.id ?? "",
    seriesNumber: 1,
    seriesTitle: "Sample Series 0001",
    book: `0190a3e4-0000-8000-8000-${String(position).padStart(12, "0")}`,
    position,
    title: `Chapter ${String(position)} of ${words}`,
    matchedIn: "fileName" as const,
    volume: null,
    file: { kind: "present" as const },
    cover: null,
    isAdult: false,
  };
}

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
      await answerOnceReleased(seriesReads);
      const { series } = findsFor(search.text);
      return series === "refused"
        ? refused()
        : { series: foundByTitle(CATALOG.slice(0, series)), next: null };
    },
    librarySearchCount: (search) => {
      const { series } = findsFor(search.text);
      return series === "refused" ? refused() : series;
    },
    librarySearchChapters: async (search) => {
      await answerOnceReleased(chapterReads);
      const { chapters } = findsFor(search.text);
      return {
        hits: Array.from({ length: chapters }, (_, index) =>
          chapterHit(search.text, index + 1),
        ),
        next: null,
        count: chapters,
      };
    },
  },
});

test.beforeEach(({ isMobile, platform, viewport }) => {
  test.skip(platform === "ios", "an iPhone lists no chapter titles");
  test.skip(
    isMobile && (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
    "a tablet lists no chapter titles",
  );
  seriesReads = { isHolding: false, waiting: [] };
  chapterReads = { isHolding: false, waiting: [] };
  asked = [];
});

function field(page: Page): Locator {
  return page.getByLabel("Search your library");
}

function pane(page: Page): Locator {
  return page.locator(PANE);
}

function series(page: Page): Locator {
  return pane(page).locator("[aria-posinset]");
}

function chapters(page: Page, words: string): Locator {
  return pane(page).getByRole("link", { name: ` of ${words}` });
}

function scrollTop(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => main.scrollTop);
}

async function openOn(page: Page, words: string): Promise<void> {
  await page.goto("/search");
  await field(page).fill(words);
  await expect(pane(page)).toBeVisible();
  await expect(pane(page)).not.toHaveAttribute("aria-busy");
}

async function changeTo(page: Page, words: string): Promise<void> {
  await typeWhereItIs(field(page), words);
  await expect.poll(() => asked).toContain(words);
  await framesPassed(page);
}

async function scrollDownEveryChapter(page: Page): Promise<number> {
  await pane(page).getByRole("button", { name: "Show all" }).click();
  await expect(chapters(page, "many chapters")).toHaveCount(40);
  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = 300;
  });
  const top = await scrollTop(page);
  expect(top).toBeGreaterThan(0);
  return top;
}

test.describe("a search's two parts", { tag: "@native" }, () => {
  test("starts series from their top after chapter titles alone were scrolled", async ({
    page,
  }) => {
    await openOn(page, "many chapters");
    await scrollDownEveryChapter(page);

    await changeTo(page, "many series");

    await expect(series(page).first()).toBeAttached();
    await expect.poll(() => scrollTop(page)).toBe(0);
  });

  test("stays scrolled until the new chapter titles are drawn, then starts at their top", async ({
    page,
  }) => {
    await openOn(page, "many chapters");
    const top = await scrollDownEveryChapter(page);
    chapterReads.isHolding = true;

    await changeTo(page, "other chapters");

    await expect(chapters(page, "many chapters")).toHaveCount(40);
    expect(await scrollTop(page)).toBe(top);
    releaseEvery(chapterReads);
    await expect(chapters(page, "other chapters")).toHaveCount(5);
    await expect.poll(() => scrollTop(page)).toBe(0);
  });

  test("drops the old series once the series answer finds none, and says so only when the chapter titles find none too", async ({
    page,
  }) => {
    await openOn(page, "series alone");
    chapterReads.isHolding = true;

    await changeTo(page, "nothing");

    const nothing = page.getByRole("heading", { name: /^Nothing matches/ });
    await expect(series(page)).toHaveCount(0);
    await expect(nothing).toHaveCount(0);
    releaseEvery(chapterReads);
    await expect(nothing).toBeVisible();
  });

  test("keeps the old chapter titles, without the old series, until the chapter answer is in", async ({
    page,
  }) => {
    await openOn(page, "both parts");
    chapterReads.isHolding = true;

    await changeTo(page, "chapters alone");

    await expect(series(page)).toHaveCount(0);
    await expect(chapters(page, "both parts")).toHaveCount(2);
    releaseEvery(chapterReads);
    await expect(chapters(page, "chapters alone")).toHaveCount(2);
    await expect(chapters(page, "both parts")).toHaveCount(0);
  });

  test("shows the new chapter titles under the old series until the series answer is in", async ({
    page,
  }) => {
    await openOn(page, "both parts");
    seriesReads.isHolding = true;

    await changeTo(page, "chapters alone");

    await expect(chapters(page, "chapters alone")).toHaveCount(2);
    await expect(series(page)).toHaveCount(3);
    releaseEvery(seriesReads);
    await expect(series(page)).toHaveCount(0);
    await expect(chapters(page, "chapters alone")).toHaveCount(2);
  });

  test("keeps no failure under words that have not failed", async ({
    page,
  }) => {
    await openOn(page, "refused series");
    await expect(pane(page).getByText(FAILED)).toBeVisible();
    seriesReads.isHolding = true;
    chapterReads.isHolding = true;

    await changeTo(page, "both parts");

    await expect(page.getByRole("main").getByText(FAILED)).toHaveCount(0);
    releaseEvery(seriesReads);
    releaseEvery(chapterReads);
    await expect(series(page)).toHaveCount(3);
  });

  test("says the results are busy while they are those of the words before", async ({
    page,
  }) => {
    await openOn(page, "both parts");
    seriesReads.isHolding = true;
    chapterReads.isHolding = true;

    await changeTo(page, "series alone");

    await expect(pane(page)).toHaveAttribute("aria-busy", "true");
    releaseEvery(seriesReads);
    await framesPassed(page);
    await expect(pane(page)).toHaveAttribute("aria-busy", "true");
    releaseEvery(chapterReads);
    await expect(pane(page)).not.toHaveAttribute("aria-busy");
  });

  test("opens a chapter title kept from the words before when it is pressed", async ({
    page,
  }) => {
    await openOn(page, "both parts");
    seriesReads.isHolding = true;
    chapterReads.isHolding = true;
    await changeTo(page, "chapters alone");

    await chapters(page, "both parts").first().click();

    await expect(page).toHaveURL(
      new RegExp(`/read/${chapterHit("", 1).book}$`),
    );
  });

  test("draws and says the same once the window stops listing chapter titles", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a Mac lists them at any width");
    await openOn(page, "chapters alone");
    await expect(chapters(page, "chapters alone")).toHaveCount(2);

    await page.setViewportSize(TABLET_WIDE);

    await expect(page.getByRole("status").first()).toContainText(
      "Nothing matches",
    );
    await expect(chapters(page, "chapters alone")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: /^Nothing matches/ }),
    ).toBeVisible();
  });
});
