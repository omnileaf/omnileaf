import type { Locator, Page } from "@playwright/test";

import type { AdultContent } from "../../src/lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import { refused } from "./failed-actions.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const CATALOG = sampleSeries(3).map((series, index) => ({
  ...series,
  cover: `covers/${String(index + 1)}`,
  isAdult: index === 1,
}));
const ADULT = CATALOG[1];
const ADULT_TITLE = ADULT?.title ?? "";
const ADULT_CHAPTER = "Harbour chapter 18";
const CHAPTER_HITS = [
  {
    series: ADULT?.id ?? "",
    seriesNumber: ADULT?.localNumber ?? 1,
    seriesTitle: ADULT_TITLE,
    book: "0190a3e4-0000-8000-8000-000000000118",
    position: 1,
    title: ADULT_CHAPTER,
    matchedIn: "fileName" as const,
    volume: null,
    file: { kind: "present" as const },
    cover: ADULT?.cover ?? null,
    isAdult: true,
  },
];

let stored: AdultContent = NEW_ADULT_CONTENT;
let isReadRefused = false;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: CATALOG, next: null }),
    librarySearch: () => ({ series: foundByTitle(CATALOG), next: null }),
    librarySearchCount: () => CATALOG.length,
    librarySearchChapters: () => ({
      hits: CHAPTER_HITS,
      next: null,
      count: CHAPTER_HITS.length,
    }),
    libraryAdultContent: () => (isReadRefused ? refused() : stored),
  },
});

async function search(page: Page): Promise<void> {
  await page.goto("/search");
  await page
    .getByRole("main")
    .getByRole("searchbox", { name: "Search your library" })
    .fill("sample");
  await expect(
    page.getByRole("link", { name: new RegExp(ADULT_CHAPTER) }),
  ).toBeVisible();
}

function seriesCover(page: Page): Locator {
  return page
    .getByRole("list", { name: "Series found" })
    .getByRole("listitem")
    .filter({ hasText: ADULT_TITLE })
    .locator('[data-slot="list-cover"] img');
}

function chapterCover(page: Page): Locator {
  return page
    .getByRole("link", { name: new RegExp(ADULT_CHAPTER) })
    .locator('[data-slot="list-cover"] img');
}

test.describe(
  "18+ covers in an Android phone's search",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's search rows");
      isReadRefused = false;
    });

    test("blurs an 18+ series' cover in a chapter result while 18+ covers are blurred", async ({
      page,
    }) => {
      stored = { ...NEW_ADULT_CONTENT, treatment: "blur" };
      await search(page);

      await expect(chapterCover(page)).toHaveCSS("filter", /blur/);
    });

    test("shows an 18+ series' cover in a chapter result while 18+ covers are shown", async ({
      page,
    }) => {
      stored = { ...NEW_ADULT_CONTENT, treatment: "show" };
      await search(page);

      await expect(chapterCover(page)).toHaveCSS("filter", "none");
    });

    test("blurs an 18+ series' cover in its series result while 18+ covers are blurred", async ({
      page,
    }) => {
      stored = { ...NEW_ADULT_CONTENT, treatment: "blur" };
      await search(page);

      await expect(seriesCover(page)).toHaveCSS("filter", /blur/);
    });

    test("shows an 18+ series' cover in its series result while 18+ covers are shown", async ({
      page,
    }) => {
      stored = { ...NEW_ADULT_CONTENT, treatment: "show" };
      await search(page);

      await expect(seriesCover(page)).toHaveCSS("filter", "none");
    });

    test("blurs an 18+ series' cover in both results while 18+ series are hidden, should one reach them", async ({
      page,
    }) => {
      stored = { ...NEW_ADULT_CONTENT, treatment: "hide" };
      await search(page);

      await expect(seriesCover(page)).toHaveCSS("filter", /blur/);
      await expect(chapterCover(page)).toHaveCSS("filter", /blur/);
    });

    test("keeps an 18+ series' cover blurred in both results when the setting can't be read", async ({
      page,
    }) => {
      stored = { ...NEW_ADULT_CONTENT, treatment: "show" };
      isReadRefused = true;
      await search(page);

      await expect(seriesCover(page)).toHaveCSS("filter", /blur/);
      await expect(chapterCover(page)).toHaveCSS("filter", /blur/);
    });
  },
);
