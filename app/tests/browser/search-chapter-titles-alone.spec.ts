import type { Locator, Page } from "@playwright/test";

import type { ListedTitles } from "../../src/lib/ipc/bindings.ts";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, settleOnceAnswered } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const CATALOG = sampleSeries(3);
const FIRST = CATALOG[0];
const SERIES_WORD = "sample";
const CHAPTER_WORD = "arrival";
const NOTHING = "nothing-here";
const NOTHING_MATCHES = /^Nothing matches/;
const HEADING_HEIGHT = 44;
const HEADING_UNDER_SCOPE = 12;
const TABLET = { width: MEDIUM_MIN_WIDTH + 100, height: 1000 };
const MAC_WINDOW = { width: 1280, height: 800 };
const MOST_TABS = 12;
const FAILING_WORD = "broken";
const LONG_RUN_WORD = "stage";
const UNCOUNTED_WORD = "endless";
const LONG_RUN = 36;
const CHAPTERS_PER_PAGE = 20;
const SEARCH_FAILED = "Couldn’t search your library. Try again.";

function chapterHit(word: string, position: number) {
  return {
    series: FIRST?.id ?? "",
    seriesNumber: FIRST?.localNumber ?? 1,
    seriesTitle: FIRST?.title ?? "",
    book: `0190a3e4-0000-8000-8000-${String(position).padStart(12, "0")}`,
    position,
    title: `${word} chapter ${String(position)}`,
    matchedIn: "fileName" as const,
    volume: null,
    file: { kind: "present" as const },
    cover: null,
    isAdult: false,
  };
}

const CHAPTER_HITS = [1, 2].map((position) => chapterHit("Arrival", position));
const LONG_RUN_FIRST_PAGE = Array.from(
  { length: CHAPTERS_PER_PAGE },
  (_, index) => chapterHit("Stage", index + 1),
);
let failsLongRunRest = false;

let suggestionsAsked: [string, ListedTitles][] = [];
let chaptersAsked: string[] = [];
let seriesAnswered: string[] = [];
let releaseChapters: () => void = () => undefined;
let chaptersHeld: Promise<void> = Promise.resolve();
let heldChapterWord: string | undefined;

test.beforeEach(() => {
  suggestionsAsked = [];
  chaptersAsked = [];
  seriesAnswered = [];
  chaptersHeld = Promise.resolve();
  heldChapterWord = undefined;
  failsLongRunRest = false;
});

function searchFailed(): CommandFailure {
  return new CommandFailure({
    code: "internal",
    message: "the chapter search failed",
  });
}

function holdChapters(word: string): void {
  heldChapterWord = word;
  chaptersHeld = new Promise((resolve) => {
    releaseChapters = resolve;
  });
}

const CHAPTERS_ALONE_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: CATALOG, next: null }),
  librarySearch: (_after, search) => {
    seriesAnswered.push(search.text);
    return {
      series: foundByTitle(search.text.includes(SERIES_WORD) ? CATALOG : []),
      next: null,
    };
  },
  librarySearchCount: (search) =>
    search.text.includes(SERIES_WORD) ? CATALOG.length : 0,
  librarySearchChapters: async (search, after) => {
    chaptersAsked.push(search.text);
    if (search.text === heldChapterWord) {
      await chaptersHeld;
    }
    if (search.text.includes(FAILING_WORD)) {
      throw searchFailed();
    }
    if (search.text.includes(UNCOUNTED_WORD)) {
      return {
        hits: LONG_RUN_FIRST_PAGE,
        next: String(CHAPTERS_PER_PAGE),
        count: null,
      };
    }
    if (search.text.includes(LONG_RUN_WORD)) {
      if (after === null) {
        return {
          hits: LONG_RUN_FIRST_PAGE,
          next: String(CHAPTERS_PER_PAGE),
          count: LONG_RUN,
        };
      }
      if (failsLongRunRest) {
        throw searchFailed();
      }
      return {
        hits: Array.from({ length: LONG_RUN - CHAPTERS_PER_PAGE }, (_, index) =>
          chapterHit("Stage", CHAPTERS_PER_PAGE + index + 1),
        ),
        next: null,
        count: LONG_RUN,
      };
    }
    const hits = search.text.includes(CHAPTER_WORD) ? CHAPTER_HITS : [];
    return { hits, next: null, count: hits.length };
  },
  librarySpellingSuggestion: (search, listed) => {
    suggestionsAsked.push([search.text, listed]);
    return { text: "arrival chapter", chapterOf: FIRST?.title ?? "" };
  },
};

function field(page: Page): Locator {
  const main = page.getByRole("main");
  const name = "Search your library";
  return main
    .getByRole("combobox", { name })
    .or(main.getByRole("searchbox", { name }));
}

async function searchFor(page: Page, text: string): Promise<void> {
  await page.goto("/search");
  await field(page).fill(text);
}

function chapterHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 2, name: /^Chapter titles/ });
}

function nothingMatches(page: Page): Locator {
  return page.getByRole("heading", { name: NOTHING_MATCHES });
}

/** Notes whether the page ever drew Nothing matches, since a frame of it between two answers is gone before an assertion could see it. */
async function watchForNothingMatches(
  page: Page,
): Promise<() => Promise<boolean>> {
  await page.evaluate((words) => {
    const seen = { nothing: false };
    Reflect.set(window, "nothingMatchesSeen", seen);
    new MutationObserver(() => {
      if (document.body.innerText.includes(words)) {
        seen.nothing = true;
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }, "Nothing matches");
  return () =>
    page.evaluate(
      () =>
        (Reflect.get(window, "nothingMatchesSeen") as { nothing: boolean })
          .nothing,
    );
}

function chapterTitlesAloneTests(): void {
  test("lists chapter titles when no series matches", async ({ page }) => {
    await searchFor(page, CHAPTER_WORD);

    await expect(chapterHeading(page)).toHaveText("Chapter titles · 2");
    await expect(
      page.getByRole("link", { name: /Arrival chapter 1/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Arrival chapter 2/ }),
    ).toBeVisible();
    await expect(nothingMatches(page)).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: /^Series and books/ }),
    ).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("2 chapter titles found");
  });

  test("offers no spelling suggestion when a chapter title matches", async ({
    page,
  }) => {
    await searchFor(page, CHAPTER_WORD);
    await expect(chapterHeading(page)).toBeVisible();

    await expect(page.getByText("Did you mean")).toHaveCount(0);
    expect(suggestionsAsked).toEqual([]);
  });

  test("says Nothing matches only when neither matches", async ({ page }) => {
    await searchFor(page, SERIES_WORD);
    await expect(
      page.getByRole("heading", { name: /^Series and books/ }),
    ).toBeVisible();
    await expect(nothingMatches(page)).toHaveCount(0);

    await field(page).fill(NOTHING);

    await expect(nothingMatches(page)).toBeVisible();
    await expect(page.getByText("Did you mean")).toBeVisible();
    await expect(chapterHeading(page)).toHaveCount(0);
    expect(suggestionsAsked).toEqual([[NOTHING, "seriesAndChapters"]]);
  });

  test("says the search failed when the chapter titles fail with no series", async ({
    page,
  }) => {
    await searchFor(page, FAILING_WORD);

    await expect(
      page.getByRole("main").getByText(SEARCH_FAILED).first(),
    ).toBeVisible();
    await expect(page.getByRole("status")).toHaveText(SEARCH_FAILED);
    await expect(nothingMatches(page)).toHaveCount(0);
    expect(suggestionsAsked).toEqual([]);
  });

  test("counts every chapter title found, not only those loaded", async ({
    page,
  }) => {
    await searchFor(page, LONG_RUN_WORD);

    await expect(chapterHeading(page)).toHaveText(
      `Chapter titles · ${String(LONG_RUN)}`,
    );
    await expect(page.getByRole("status")).toHaveText(
      `${String(LONG_RUN)} chapter titles found`,
    );
  });

  test("keeps the chapter total when an earlier search answers last", async ({
    page,
  }) => {
    holdChapters(CHAPTER_WORD);
    await searchFor(page, CHAPTER_WORD);
    await expect.poll(() => chaptersAsked).toContain(CHAPTER_WORD);
    await field(page).fill(LONG_RUN_WORD);
    const count = `Chapter titles · ${String(LONG_RUN)}`;
    await expect(chapterHeading(page)).toHaveText(count);

    releaseChapters();
    await settleOnceAnswered(page);

    await expect(chapterHeading(page)).toHaveText(count);
    await expect(page.getByRole("status")).toHaveText(
      `${String(LONG_RUN)} chapter titles found`,
    );
  });

  test("keeps the titles shown and says the search failed when Show all fails", async ({
    page,
  }) => {
    failsLongRunRest = true;
    await searchFor(page, LONG_RUN_WORD);
    await expect(chapterHeading(page)).toBeVisible();

    await page.getByRole("button", { name: "Show all" }).click();

    await expect(
      page.getByRole("main").getByText(SEARCH_FAILED).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Stage chapter 20\b/ }),
    ).toBeVisible();
    await expect(chapterHeading(page)).toHaveText(
      `Chapter titles · ${String(LONG_RUN)}`,
    );
    await expect(nothingMatches(page)).toHaveCount(0);
    expect(suggestionsAsked).toEqual([]);
  });

  test("says at least as many chapter titles as are loaded when the library stopped counting", async ({
    page,
  }) => {
    await searchFor(page, UNCOUNTED_WORD);

    await expect(chapterHeading(page)).toHaveText(
      `Chapter titles · ${String(CHAPTERS_PER_PAGE)}+`,
    );
    await expect(page.getByRole("status")).toHaveText(
      `At least ${String(CHAPTERS_PER_PAGE)} chapter titles found`,
    );
  });

  test("says the failure with the chapter titles beside series and offers Show all again, which then shows every title", async ({
    page,
  }) => {
    failsLongRunRest = true;
    await searchFor(page, `${SERIES_WORD} ${LONG_RUN_WORD}`);
    const chapters = page.getByRole("region", { name: /^Chapter titles/ });
    await expect(chapters).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Series and books/ }),
    ).toBeVisible();

    await chapters.getByRole("button", { name: "Show all" }).click();

    await expect(chapters.getByText(SEARCH_FAILED)).toBeVisible();
    await expect(page.getByRole("status")).toHaveText(SEARCH_FAILED);
    await expect(
      chapters.getByRole("link", { name: /Stage chapter 20\b/ }),
    ).toBeVisible();
    await expect(chapterHeading(page)).toHaveText(
      `Chapter titles · ${String(LONG_RUN)}`,
    );

    failsLongRunRest = false;
    await chapters.getByRole("button", { name: "Show all" }).click();

    await expect(
      chapters.getByRole("link", { name: /Stage chapter 36\b/ }),
    ).toBeVisible();
    await expect(chapters.getByText(SEARCH_FAILED)).toHaveCount(0);
    await expect(page.getByRole("status")).not.toHaveText(SEARCH_FAILED);
  });

  test("draws no Nothing matches while the chapter titles are still loading", async ({
    page,
  }) => {
    await page.goto("/search");
    const sawNothing = await watchForNothingMatches(page);
    holdChapters(CHAPTER_WORD);

    await field(page).fill(CHAPTER_WORD);
    await expect.poll(() => chaptersAsked).toContain(CHAPTER_WORD);
    await expect.poll(() => seriesAnswered).toContain(CHAPTER_WORD);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
    releaseChapters();

    await expect(chapterHeading(page)).toBeVisible();
    expect(await sawNothing()).toBe(false);
    expect(suggestionsAsked).toEqual([]);
  });
}

test.describe(
  "chapter titles alone on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: CHAPTERS_ALONE_BACKEND });
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material search");
    });

    chapterTitlesAloneTests();
  },
);

test.describe("chapter titles alone on a Mac", () => {
  test.use({
    backend: CHAPTERS_ALONE_BACKEND,
    platform: "macos",
    viewport: MAC_WINDOW,
  });
  test.beforeEach(({ browserName, isMobile }) => {
    test.skip(
      browserName !== "webkit" || isMobile,
      "the Mac shows the interface in a desktop WebKit",
    );
  });

  chapterTitlesAloneTests();

  test("moves to no result with the arrow keys and opens none with Return", async ({
    page,
  }) => {
    await searchFor(page, CHAPTER_WORD);
    await expect(chapterHeading(page)).toBeVisible();

    await field(page).press("ArrowDown");
    await field(page).press("Enter");

    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveAttribute("aria-expanded", "false");
    await expect(field(page)).not.toHaveAttribute("aria-activedescendant");
    await expect(page).toHaveURL(/\/search/);
  });

  test("reaches the chapter titles with Tab", async ({ page }) => {
    await searchFor(page, CHAPTER_WORD);
    const first = page.getByRole("link", { name: /Arrival chapter 1/ });
    await expect(first).toBeVisible();

    for (let tab = 0; tab < MOST_TABS; tab += 1) {
      await page.keyboard.press("Tab");
      if (await first.evaluate((link) => link === document.activeElement)) {
        break;
      }
    }

    await expect(first).toBeFocused();
  });
});

test.describe(
  "chapter titles alone, laid out as drawn on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: CHAPTERS_ALONE_BACKEND });
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material search");
    });

    test("heads the chapter titles where the series heading would be, 12px under the scope chips and 44px tall", async ({
      page,
    }) => {
      await searchFor(page, CHAPTER_WORD);
      const everything = await boxOf(
        page
          .getByRole("group", { name: "Search in" })
          .getByRole("button", { name: "Everything" }),
      );
      const heading = await boxOf(chapterHeading(page));

      expect(heading.height).toBe(HEADING_HEIGHT);
      expect(heading.y - (everything.y + everything.height)).toBe(
        HEADING_UNDER_SCOPE,
      );
    });
  },
);

test.describe(
  "a word only chapter titles hold, where chapter titles are not listed",
  { tag: "@native" },
  () => {
    test.use({
      backend: async ({ platform }, use) => {
        await use(sampleLibraryOn(platform ?? "linux"));
      },
    });
    test.beforeEach(({ platform }) => {
      test.skip(
        platform === "android",
        "the Android phone lists chapter titles",
      );
    });

    test("says Nothing matches and offers no chapter title as the spelling meant", async ({
      page,
    }) => {
      await searchFor(page, "harbor gat");

      await expect(nothingMatches(page)).toBeVisible();
      await expect(page.getByText("Check the spelling")).toBeVisible();
      await expect(page.getByText("Did you mean")).toHaveCount(0);
    });
  },
);

test.describe(
  "a word only chapter titles hold, on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({
      viewport: TABLET,
      backend: sampleLibraryOn("android"),
    });
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's search");
    });

    test("says Nothing matches and offers no chapter title as the spelling meant", async ({
      page,
    }) => {
      await searchFor(page, "harbor gat");

      await expect(nothingMatches(page)).toBeVisible();
      await expect(page.getByText("Did you mean")).toHaveCount(0);
      await expect(chapterHeading(page)).toHaveCount(0);
    });
  },
);

test.describe(
  "a word only chapter titles hold, in the sample library on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("android") });
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material search");
    });

    test("lists the chapter titles holding it", async ({ page }) => {
      await searchFor(page, CHAPTER_WORD);

      await expect(
        page.getByRole("link", { name: /Arrival at the Harbour Gate/ }),
      ).toBeVisible();
      await expect(nothingMatches(page)).toHaveCount(0);
    });

    test("still offers the chapter title a slip was meant to be", async ({
      page,
    }) => {
      await searchFor(page, "harbor gat");

      await expect(page.getByText("Did you mean harbour gate?")).toBeVisible();
    });
  },
);
