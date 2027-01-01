import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import { ANDROID_WINDOWS } from "./android-dialogs.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { sampleSeries } from "./series-catalog.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const WINDOWS = [ANDROID_WINDOWS.sideways, ANDROID_WINDOWS.upright] as const;
const SCHEMES = ["light", "dark"] as const;
const LANGUAGES = [
  ["English", "en", english],
  ["the long test language", "en-XA", pseudo],
] as const;
const FIELD_HEIGHT = 56;
const FIELD_ICON = 24;
const FIELD_ICON_START = 16;
const FIELD_WORDS_START = 56;
const START_UNDER_FIELD = 8;
const SCOPE_UNDER_FIELD = 14;
const HEADING_UNDER_SCOPE = 12;
const HEADING_HEIGHT = 44;
const SECTION_GAP = 16;
const SCOPE_GAP = 8;
const RESULT_ROW = 88;
const CHAPTER_ROW = 72;
const LIST_COVER = 56;
const COVER = { width: 144, height: 216 };
const NOTHING_HINT_WIDTH = 320;
const WAYS = [
  "search_by_title",
  "search_by_creator",
  "search_by_tag",
  "search_by_chapter",
  "search_by_words",
] as const;

const CATALOG = sampleSeries(3);
const FIRST = CATALOG[0];
const LAST = CATALOG.at(-1);

function chapterHit(position: number) {
  return {
    series: FIRST?.id ?? "",
    seriesNumber: FIRST?.localNumber ?? 1,
    seriesTitle: FIRST?.title ?? "",
    book: `0190a3e4-0000-8000-8000-${String(position).padStart(12, "0")}`,
    position,
    title: `Chapter ${String(position)} · The Harbour Gate at Night`,
    matchedIn: "fileName" as const,
    volume: 3,
    file: {
      kind: position === 2 ? ("notConnected" as const) : ("present" as const),
    },
    cover: null,
    isAdult: false,
  };
}

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: CATALOG, next: null }),
  librarySearch: (_after, { text }) => ({
    series: text === "harbour" ? foundByTitle(CATALOG) : [],
    next: null,
  }),
  librarySearchCount: ({ text }) => (text === "harbour" ? CATALOG.length : 0),
  librarySearchChapters: ({ text }) => {
    const hits = text === "harbour" ? [chapterHit(1), chapterHit(2)] : [];
    return { hits, next: null, count: hits.length };
  },
  librarySpellingSuggestion: (_search, listed) =>
    listed === "seriesAndChapters"
      ? { text: "harbour gate", chapterOf: FIRST?.title ?? "" }
      : null,
};

function searchBox(page: Page): Locator {
  return page.getByRole("main").getByRole("searchbox");
}

async function searchFor(page: Page, words: string): Promise<void> {
  await page.goto("/search");
  await searchBox(page).fill(words);
  await expect(page.locator("[data-search-results-pane]")).toBeVisible();
}

async function speak(page: Page, language: string): Promise<void> {
  await page.addInitScript((chosen) => {
    localStorage.setItem("omnileaf.language", chosen);
  }, language);
}

async function rememberSearches(page: Page): Promise<void> {
  await page.addInitScript((atMs) => {
    localStorage.setItem(
      "omnileaf.recentSearches",
      JSON.stringify([
        { text: "harbour gate", atMs },
        { text: "unread manga", atMs },
      ]),
    );
  }, Date.now());
}

testOnlyInItsWebview("android");
test.use({ platform: "android", backend: BACKEND });

for (const { held, viewport } of WINDOWS) {
  test.describe(`Search on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    test("draws the field 56px high with a 24px icon, the words 56px in", async ({
      page,
    }) => {
      await searchFor(page, "harbour");
      const input = searchBox(page);
      const field = await boxOf(input.locator(".."));
      const icon = input.locator("..").locator("[data-icon=search]");
      const drawn = await boxOf(icon);

      expect(field.height).toBe(FIELD_HEIGHT);
      expect([drawn.width, drawn.height]).toEqual([FIELD_ICON, FIELD_ICON]);
      expect(drawn.x - field.x).toBe(FIELD_ICON_START);
      expect((await boxOf(input)).x - field.x).toBe(FIELD_WORDS_START);
      await expect(icon).toHaveCSS(
        "color",
        await tokenColour(page, "--color-foreground"),
      );
      expect(
        field.x -
          (await page
            .getByRole("link", { name: english.search_back })
            .evaluate((back) => back.getBoundingClientRect().right)),
      ).toBe(FIELD_ICON_START);
    });

    test("starts with everything the phone lists, 16px from section to section", async ({
      page,
    }) => {
      await page.goto("/search");
      const ways = page.getByRole("region", { name: english.search_by });
      const filters = page.getByRole("region", {
        name: english.search_type_to_filter,
      });
      const field = await boxOf(searchBox(page).locator(".."));
      const heading = await boxOf(ways.getByRole("heading"));
      const rows = await boxOf(ways.getByRole("list"));
      const next = await boxOf(filters.getByRole("heading"));

      await expect(ways.getByRole("listitem")).toHaveText(
        WAYS.map((way) => new RegExp(`^\\s*${english[way]}`, "u")),
      );
      await expect(filters.getByRole("listitem")).toHaveCount(7);
      expect(heading.y - (field.y + field.height)).toBe(START_UNDER_FIELD);
      expect(heading.height).toBe(HEADING_HEIGHT);
      expect(next.y - (rows.y + rows.height)).toBe(SECTION_GAP);
    });

    test("sets the scopes 8px apart, and the results 12px under them", async ({
      page,
    }) => {
      await searchFor(page, "harbour");
      const scopes = page.getByRole("group", { name: english.search_scope });
      const field = await boxOf(searchBox(page).locator(".."));
      const first = await boxOf(
        scopes.getByRole("button", { name: english.search_everything }),
      );
      const second = await boxOf(
        scopes.getByRole("button", { name: english.search_scope_manga }),
      );
      const heading = await boxOf(
        page.getByRole("heading", { name: /^Series and books/u }),
      );

      expect(first.y - (field.y + field.height)).toBe(SCOPE_UNDER_FIELD);
      expect(second.x - (first.x + first.width)).toBeCloseTo(SCOPE_GAP, 1);
      expect(heading.y - (first.y + first.height)).toBe(HEADING_UNDER_SCOPE);
      expect(heading.height).toBe(HEADING_HEIGHT);
    });

    test("lists the chapter titles that match under the series, their covers in line with the headings", async ({
      page,
    }) => {
      await searchFor(page, "harbour");
      const heading = page.getByRole("heading", {
        name: "Chapter titles · 2",
      });
      const row = page.getByRole("link", { name: /Chapter 1 ·/u });
      const cover = await boxOf(row.locator("[data-slot=list-cover]"));

      expect((await boxOf(row)).height).toBeCloseTo(CHAPTER_ROW, 1);
      expect(cover.height).toBeCloseTo(LIST_COVER, 0);
      expect(cover.x).toBe((await boxOf(heading)).x);
      await row.click();
      await expect(page).toHaveURL(new RegExp(`/read/${chapterHit(1).book}$`));
    });

    test("offers the chapter title a slip was meant to be", async ({
      page,
    }) => {
      await searchFor(page, "harbor gat");
      const hint = page.locator("[data-slot=empty-description]");

      await expect(hint).toContainText(
        `Did you mean harbour gate? It’s a chapter title in ${FIRST?.title ?? ""}.`,
      );
      expect((await boxOf(hint)).width).toBeLessThanOrEqual(NOTHING_HINT_WIDTH);
      await hint.getByRole("button", { name: "harbour gate" }).click();
      await expect(searchBox(page)).toHaveValue("harbour gate");
    });

    for (const [spoken, language, words] of LANGUAGES) {
      for (const isTheApps of [true, false]) {
        test(`keeps ${spoken} whole at 200% by ${isTheApps ? "the app's text size" : "Android's font size"}`, async ({
          page,
          isMobile,
        }) => {
          test.skip(
            !isTheApps && !isMobile,
            "a desktop browser never zooms type alone",
          );
          await speak(page, language);
          await rememberSearches(page);
          if (isTheApps) {
            await setTextScale(page, LARGEST_TEXT_SCALE);
          }
          await page.goto("/search");
          await expect(
            page.getByText(words.search_by_words, { exact: true }),
          ).toBeVisible();
          if (!isTheApps) {
            await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
          }

          expect(await sidewaysOverflow(page, "main")).toEqual([]);
          expect(await textClippedUnmarked(page)).toEqual([]);

          await searchBox(page).fill("harbour");
          await expect(
            page.getByRole("link", { name: /Chapter 1 ·/u }),
          ).toBeVisible();
          expect(await sidewaysOverflow(page, "main")).toEqual([]);
          expect(await textClippedUnmarked(page)).toEqual([]);
        });
      }
    }

    for (const colorScheme of SCHEMES) {
      test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await rememberSearches(page);
        await page.goto("/search");
        await expect(
          page.getByRole("heading", { name: english.search_by }),
        ).toBeVisible();
        expect(await accessibilityViolations(page)).toEqual([]);

        await searchBox(page).fill("harbour");
        await expect(
          page.getByRole("link", { name: /Chapter 1 ·/u }),
        ).toBeVisible();
        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  });
}

test.describe("Search on a tablet on its side", { tag: "@native" }, () => {
  test.use({ viewport: ANDROID_WINDOWS.sideways.viewport });

  test("starts the chapter titles 16px under the covers", async ({ page }) => {
    await searchFor(page, "harbour");
    const covers = await boxOf(
      page.getByRole("list", { name: english.search_results }),
    );
    const heading = await boxOf(
      page.getByRole("heading", { name: "Chapter titles · 2" }),
    );

    expect(heading.y - (covers.y + covers.height)).toBeCloseTo(SECTION_GAP, 1);
  });
});

test.describe("Search on a tablet held upright", { tag: "@native" }, () => {
  test.use({ viewport: ANDROID_WINDOWS.upright.viewport });

  test("lists the series in the phone's rows, one under another", async ({
    page,
  }) => {
    await searchFor(page, "harbour");
    const rows = page
      .getByRole("list", { name: english.search_results })
      .getByRole("listitem");
    const [first, second] = [
      await boxOf(rows.nth(0)),
      await boxOf(rows.nth(1)),
    ];
    const cover = await boxOf(rows.first().locator("[data-slot=list-cover]"));
    const heading = await boxOf(
      page.getByRole("heading", { name: /^Series and books/u }),
    );

    expect(first.height).toBe(RESULT_ROW);
    expect(second.y).toBe(first.y + first.height);
    expect(cover.height).toBeCloseTo(LIST_COVER, 0);
    expect(cover.x).toBe(heading.x);
  });

  test("turns its rows into covers when the tablet is turned, and moves through them by arrow keys", async ({
    page,
  }) => {
    await searchFor(page, "harbour");
    await page.setViewportSize(ANDROID_WINDOWS.sideways.viewport);
    const list = page.getByRole("list", { name: english.search_results });
    const cover = list.locator("[data-slot=list-cover]").first();

    await expect(cover).toHaveCSS("border-top-width", "0px");
    await expect(cover).toHaveCSS("border-top-left-radius", "4px");
    const { width, height } = await boxOf(cover);
    expect(width).toBeCloseTo(COVER.width, 0);
    expect(height).toBeCloseTo(COVER.height, 0);
    await searchBox(page).press("ArrowDown");
    await page.keyboard.press("End");
    await expect(
      list.getByRole("link", { name: new RegExp(LAST?.title ?? "") }),
    ).toBeFocused();
  });
});
