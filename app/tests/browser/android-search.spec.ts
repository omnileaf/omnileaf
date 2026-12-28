import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  targetOf,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const CATALOG = sampleSeries(6);
const CHIP_HEIGHT = 32;
const CHIP_RADIUS = "8px";
const CHIP_FONT = "14px";
const CHIP_LINE = "20px";
const CHIP_WEIGHT = "500";
const SCOPE_GAP = 8;
const LINE_UNDER_SCOPE = 12;
const HEADING_UNDER_LINE = 16;
const ROOM_AFTER_WORDS = 24;

const TABLET = { width: MEDIUM_MIN_WIDTH + 100, height: 1000 };
const NOTHING = "nothing-here";
const CHAPTER_HITS = [1, 2].map((position) => ({
  series: CATALOG[0]?.id ?? "",
  seriesNumber: CATALOG[0]?.localNumber ?? 1,
  seriesTitle: CATALOG[0]?.title ?? "",
  book: `0190a3e4-0000-8000-8000-00000000010${String(position)}`,
  position,
  title: `Harbour chapter ${String(position)}`,
  matchedIn: "fileName" as const,
  volume: null,
  file: { kind: "present" as const },
  cover: CATALOG[0]?.cover ?? null,
  isAdult: false,
}));

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: CATALOG, next: null }),
    librarySearch: (_after, search) => ({
      series: foundByTitle(search.text.includes(NOTHING) ? [] : CATALOG),
      next: null,
    }),
    librarySearchCount: (search) =>
      search.text.includes(NOTHING) ? 0 : CATALOG.length,
    librarySearchChapters: (search) =>
      search.text.includes(NOTHING)
        ? { hits: [], next: null, count: 0 }
        : { hits: CHAPTER_HITS, next: null, count: CHAPTER_HITS.length },
  },
});

function scope(page: Page): Locator {
  return page.getByRole("group", { name: "Search in" });
}

async function openSearch(page: Page): Promise<Locator> {
  await page.goto("/search");
  await page
    .getByRole("main")
    .getByRole("searchbox", { name: "Search your library" })
    .fill("sample");
  const chips = scope(page);
  await expect(chips).toBeVisible();
  return chips;
}

test.describe(
  "the library's search on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material search");
    });

    test("takes the whole screen, with the navigation bar gone and the dialog colour behind", async ({
      page,
    }) => {
      await page.goto("/search");

      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      await expect(page.locator("[data-search-bar]")).toBeVisible();
      await expect(page.locator("[data-search-view]")).toHaveCSS(
        "background-color",
        "rgb(226, 234, 226)",
      );
    });

    test("sets a flat 72px bar with a 1px divider under it, a 24px back arrow and no magnifier", async ({
      page,
    }) => {
      await page.goto("/search");
      const bar = page.locator("[data-search-bar]");
      const field = bar.getByRole("searchbox").locator("xpath=..");

      expect((await boxOf(bar)).height).toBe(72);
      expect((await boxOf(bar)).width).toBe(page.viewportSize()?.width ?? 0);
      await expect(bar).toHaveCSS("border-bottom-width", "1px");
      await expect(field).toHaveCSS("border-top-left-radius", "0px");
      await expect(field).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(bar.locator("[data-icon='search']")).toHaveCount(0);
      expect((await boxOf(bar.locator("[data-icon='arrow-left']"))).width).toBe(
        24,
      );
    });

    test("keeps the 40px back arrow's touch area at 48px", async ({ page }) => {
      await page.goto("/search");
      const back = page.getByRole("link", { name: "Back to the library" });

      expect(await boxOf(back)).toMatchObject({ width: 40, height: 40 });
      expect(await targetOf(back)).toMatchObject({ width: 48, height: 48 });
    });

    test("clears the field with a 48px plain button and a 24px cross", async ({
      page,
    }) => {
      await page.goto("/search");
      const bar = page.locator("[data-search-bar]");
      await bar.getByRole("searchbox").fill("sample");
      const clear = bar.getByRole("button", { name: "Clear" });

      expect(await boxOf(clear)).toMatchObject({ width: 48, height: 48 });
      await expect(clear).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      expect((await boxOf(clear.locator("[data-icon='x']"))).width).toBe(24);
    });

    test("lists the five things to search for with 24px icons 16px in and their words 56px in", async ({
      page,
    }) => {
      await page.goto("/search");
      const rows = page.getByRole("heading", { name: "You can search for" });
      const list = rows.locator("xpath=following-sibling::ul");

      await expect(list.getByRole("listitem")).toHaveText([
        /Title or series/,
        /Writer or artist/,
        /Tag/,
        /Chapter title/,
        /Words inside books.*Coming with books/,
      ]);
      for (const row of await list.getByRole("listitem").all()) {
        const icon = await boxOf(row.locator("[data-icon]"));
        expect(icon.x).toBe(16);
        expect(icon.width).toBe(24);
      }
      const words = await boxOf(
        list.getByText("Title or series", { exact: true }),
      );
      expect(words.x).toBe(56);
    });

    test("pads the section headings and the filter example 16px from both edges", async ({
      page,
    }) => {
      await page.goto("/search");

      for (const name of ["You can search for", "Type a filter to narrow"]) {
        const heading = await boxOf(page.getByRole("heading", { name }));
        expect(heading.x).toBe(16);
      }
      const example = page.getByText("For example,", { exact: false });
      expect((await boxOf(example)).x).toBe(16);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`lists seven typed filters, the four that cannot narrow a search yet read out as coming soon, with no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/search");
        const heading = page.getByRole("heading", {
          name: "Type a filter to narrow",
        });
        const words = heading.locator("xpath=following-sibling::ul//code");

        await expect(words).toHaveText([
          "unread",
          "started",
          "finished",
          /^downloaded\s*downloaded, coming soon$/,
          /^manga\s*manga, coming soon$/,
          /^books\s*books, coming soon$/,
          /^18\+\s*18\+, coming soon$/,
        ]);
        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test("heads the chapter titles in the green accent and lists each under its series", async ({
      page,
    }) => {
      await openSearch(page);
      const heading = page.getByRole("heading", { name: "Chapter titles · 2" });

      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(
        page.getByRole("link", { name: /Harbour chapter 1/ }),
      ).toBeVisible();
    });

    test("draws each scope as a 32px chip with an 8px corner and a 1px outline, 14px on a 20px line at 500", async ({
      page,
    }) => {
      const chips = await openSearch(page);
      const chip = chips.getByRole("button", { name: "Manga" });

      expect((await boxOf(chip)).height).toBeCloseTo(CHIP_HEIGHT, 0);
      await expect(chip).toHaveCSS("border-top-left-radius", CHIP_RADIUS);
      await expect(chip).toHaveCSS("font-size", CHIP_FONT);
      await expect(chip).toHaveCSS("line-height", CHIP_LINE);
      await expect(chip).toHaveCSS("font-weight", CHIP_WEIGHT);
      const outline = await tokenColour(
        page,
        "--native-color-button-outline-edge",
      );
      expect(
        await chip.evaluate((element) => getComputedStyle(element).boxShadow),
      ).toContain(`${outline} 0px 0px 0px 1px inset`);
    });

    test("turns a typed filter into a 32px outlined chip inside the field, with an 18px cross that removes it", async ({
      page,
    }) => {
      await page.goto("/search");
      const field = page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" });
      await field.fill("unread sample");
      const inField = field.locator("xpath=..");
      const chip = inField.getByRole("listitem").filter({ hasText: "Unread" });

      const chipBox = await boxOf(chip);
      const fieldBox = await boxOf(inField);
      const remove = chip.getByRole("button", {
        name: "Remove the Unread filter",
      });

      expect(chipBox.height).toBeCloseTo(CHIP_HEIGHT, 0);
      expect(chipBox.y).toBeGreaterThanOrEqual(fieldBox.y);
      expect(chipBox.y + chipBox.height).toBeLessThanOrEqual(
        fieldBox.y + fieldBox.height,
      );
      await expect(chip).toHaveCSS("border-top-left-radius", CHIP_RADIUS);
      await expect(chip).toHaveCSS(
        "box-shadow",
        new RegExp(
          `${RegExp.escape(await tokenColour(page, "--native-color-button-outline-edge"))} 0px 0px 0px 1px inset`,
        ),
      );
      expect(
        (await boxOf(remove.locator("svg, [data-icon]"))).width,
      ).toBeCloseTo(18, 0);

      await remove.click();

      await expect(chip).toHaveCount(0);
    });

    test("draws nothing found with a 48px muted search icon, a 22px title and 14px lines", async ({
      page,
    }) => {
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill(NOTHING);
      const title = page.getByRole("heading", { name: /^Nothing matches/ });
      await expect(title).toBeVisible();

      await expect(title).toHaveCSS("font-size", "22px");
      await expect(title).toHaveCSS("line-height", "28px");
      await expect(title).toHaveCSS("font-weight", "400");
      const hint = page.getByText("Check the spelling", { exact: false });
      await expect(hint).toHaveCSS("font-size", "14px");
      await expect(hint).toHaveCSS("line-height", "20px");
      const icon = page.locator(
        "[data-slot=empty-media] :is(svg, [data-icon])",
      );
      expect((await boxOf(icon)).width).toBeCloseTo(48, 0);
      await expect(page.getByText("Coming with Browse.")).toHaveCSS(
        "font-size",
        "14px",
      );
    });

    test("centres each scope's label between the chip's top and bottom", async ({
      page,
    }) => {
      const chips = await openSearch(page);
      const chip = chips.getByRole("button", { name: "Manga" });

      const chipBox = await boxOf(chip);
      const labelBox = await boxOf(chip.locator("span").first());

      expect(labelBox.y + labelBox.height / 2).toBeCloseTo(
        chipBox.y + chipBox.height / 2,
        0,
      );
    });

    test("fills the chosen scope with the soft accent and ticks it, leaving the others outlined", async ({
      page,
    }) => {
      const chips = await openSearch(page);
      const everything = chips.getByRole("button", { name: "Everything" });
      const manga = chips.getByRole("button", { name: "Manga" });

      await expect(everything).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-accent-soft"),
      );
      await expect(everything.locator("svg, [data-icon]")).toHaveCount(1);
      await expect(manga.locator("svg, [data-icon]")).toHaveCount(0);

      await manga.click();

      await expect(manga).toHaveAttribute("aria-pressed", "true");
      await expect(manga.locator("svg, [data-icon]")).toHaveCount(1);
      await expect(everything.locator("svg, [data-icon]")).toHaveCount(0);
    });

    test("heads the results in the green accent at 14px on a 20px line at 500", async ({
      page,
    }) => {
      await openSearch(page);
      const heading = page.getByRole("heading", { name: /^Series and books/ });

      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("line-height", "20px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(heading).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
    });

    test("sets each result's title at 16px on a 24px line in regular weight, with the match a touch heavier and unfilled", async ({
      page,
    }) => {
      await openSearch(page);
      const row = page
        .getByRole("list", { name: "Series found" })
        .getByRole("listitem")
        .first();
      const title = row.locator("p").first();
      const match = row.locator("mark").first();

      await expect(title).toHaveCSS("font-size", "16px");
      await expect(title).toHaveCSS("line-height", "24px");
      await expect(title).toHaveCSS("font-weight", "400");
      await expect(match).toHaveCSS("font-weight", "500");
      await expect(match).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });

    test("ends the words of a series and of a chapter 24px before the edge", async ({
      page,
    }) => {
      await openSearch(page);
      const width = page.viewportSize()?.width ?? 0;
      const lines = [
        page.getByRole("list", { name: "Series found" }).locator("p").first(),
        page
          .getByRole("link", { name: /^Harbour chapter 1/u })
          .locator("[data-chapter-book]"),
      ];

      const roomAfterWords = await Promise.all(
        lines.map(async (line) => {
          const words = await boxOf(line);
          return width - (words.x + words.width);
        }),
      );

      expect(roomAfterWords).toEqual([ROOM_AFTER_WORDS, ROOM_AFTER_WORDS]);
    });

    test("names and hints the field with the same Search your library", async ({
      page,
    }) => {
      await page.goto("/search");

      await expect(
        page
          .getByRole("main")
          .getByRole("searchbox", { name: "Search your library" }),
      ).toHaveAttribute("placeholder", "Search your library");
    });

    test("notes Coming with books in label small, 11px on a 16px line at 500 with 0.5px tracking", async ({
      page,
    }) => {
      await page.goto("/search");
      const note = page.getByText("Coming with books", { exact: true });

      await expect(note).toHaveCSS("font-size", "11px");
      await expect(note).toHaveCSS("line-height", "16px");
      await expect(note).toHaveCSS("font-weight", "500");
      await expect(note).toHaveCSS("letter-spacing", "0.5px");
    });

    test("heads the start screen's sections in the green accent and sets its rows at 16px with 24px icons", async ({
      page,
    }) => {
      await page.goto("/search");

      for (const name of ["You can search for", "Type a filter to narrow"]) {
        const heading = page.getByRole("heading", { name });
        await expect(heading).toHaveCSS("font-size", "14px");
        await expect(heading).toHaveCSS("font-weight", "500");
        await expect(heading).toHaveCSS(
          "color",
          await tokenColour(page, "--native-color-on-button-plain"),
        );
      }
      const row = page.getByText("Title or series", { exact: true });
      await expect(row).toHaveCSS("font-size", "16px");
      await expect(row).toHaveCSS("line-height", "24px");
      expect(
        (
          await boxOf(
            page
              .locator("li", { hasText: "Title or series" })
              .locator("[data-icon]"),
          )
        ).width,
      ).toBeCloseTo(24, 0);
    });

    test("sets the chips 8px apart in one row that scrolls sideways", async ({
      page,
    }) => {
      const chips = await openSearch(page);
      const first = await boxOf(
        chips.getByRole("button", { name: "Everything" }),
      );
      const second = await boxOf(chips.getByRole("button", { name: "Manga" }));

      expect(second.x - (first.x + first.width)).toBeCloseTo(SCOPE_GAP, 0);
      expect(second.y).toBeCloseTo(first.y, 0);
      await expect(chips).toHaveCSS("overflow-x", "auto");
    });
  },
);

test.describe(
  "the library's search on an Android tablet",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's search");
    });
    test.use({ viewport: TABLET });

    test("lists no chapter titles, which only the Android phone and macOS search for", async ({
      page,
    }) => {
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill("sample");

      await expect(
        page.getByText(CATALOG[0]?.title ?? "").first(),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Chapter titles/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: /Harbour chapter 1/ }),
      ).toHaveCount(0);
    });
  },
);

const SCOPE_UNDER_BAR = 12;
const HEADING_UNDER_SCOPE = 12;
const FIRST_HEADING_UNDER_BAR = 8;
const HEADING_HEIGHT = 44;
const SECTION_GAP = 16;
const CHECK = 18;
const CHIP_START = 8;
const RESULT_HEIGHT = 88;
const RESULT_COVER = { x: 16, width: 37, height: 56 };
const RESULT_TEXT_START = 69;
const NOTHING_CENTRE_UNDER_BAR = 358;
const SYSTEM_INSET = 24;
const FIELD_CHIP_REMOVE = 24;
const FIELD_CHIP_END = 4;
const TOUCH_TARGET = 48;
const SEARCH_BAR_HEIGHT = 72;
const TAP_OFF_CENTRE = 20;
const CLEAR_END = 4;
const FILTER_WORD_HEIGHT = 24;
const NOTHING_HINT_WIDTH = 320;
const SOURCES_BUTTON = 40;
const SOURCES_ICON = 20;

function sectionHeading(page: Page, name: string | RegExp): Locator {
  return page.getByRole("heading", { level: 2, name });
}

async function barEnd(page: Page): Promise<number> {
  const bar = await boxOf(page.locator("[data-search-bar]"));
  return bar.y + bar.height;
}

test.describe(
  "the library's search laid out as drawn, on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material search");
    });

    test("heads each start section 44px tall, 16px under the one above", async ({
      page,
    }) => {
      await page.goto("/search");
      const searchFor = await boxOf(sectionHeading(page, "You can search for"));
      const filters = await boxOf(
        sectionHeading(page, "Type a filter to narrow"),
      );
      const searchables = await boxOf(
        page
          .getByRole("region", { name: "You can search for" })
          .getByRole("list"),
      );

      expect(searchFor.y - (await barEnd(page))).toBe(FIRST_HEADING_UNDER_BAR);
      expect(searchFor.height).toBe(HEADING_HEIGHT);
      expect(filters.height).toBe(HEADING_HEIGHT);
      expect(filters.y - (searchables.y + searchables.height)).toBe(
        SECTION_GAP,
      );
    });

    test("sets each filter word in 14px type on a 24px chip with a 4px corner", async ({
      page,
    }) => {
      await page.goto("/search");
      const word = page.locator("code").filter({ hasText: "unread" });

      await expect(word).toHaveCSS("font-size", "14px");
      await expect(word).toHaveCSS("line-height", "20px");
      await expect(word).toHaveCSS("border-top-left-radius", "4px");
      await expect(word).toHaveCSS("padding-left", "6px");
      expect((await boxOf(word)).height).toBe(FILTER_WORD_HEIGHT);
    });

    test("puts the scope chips 12px under the bar and the results heading 12px under the chips", async ({
      page,
    }) => {
      const chips = await openSearch(page);
      const everything = await boxOf(
        chips.getByRole("button", { name: "Everything" }),
      );
      const heading = await boxOf(sectionHeading(page, /^Series and books/));

      expect(everything.y - (await barEnd(page))).toBe(SCOPE_UNDER_BAR);
      expect(heading.height).toBe(HEADING_HEIGHT);
      expect(heading.y - (everything.y + everything.height)).toBe(
        HEADING_UNDER_SCOPE,
      );
    });

    test("says under the scope chips how a typed filter narrows the results, 12px under them and 16px over the results heading", async ({
      page,
    }) => {
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill("unread sample");
      const line = page.getByText("Unread only, matching “sample”.", {
        exact: true,
      });
      await expect(line).toBeVisible();
      const everything = await boxOf(
        scope(page).getByRole("button", { name: "Everything" }),
      );
      const said = await boxOf(line);
      const heading = await boxOf(sectionHeading(page, /^Series and books/));

      expect(said.y - (everything.y + everything.height)).toBe(
        LINE_UNDER_SCOPE,
      );
      expect(heading.y - (said.y + said.height)).toBe(HEADING_UNDER_LINE);
      expect(said.x).toBe(heading.x);
      await expect(line).toHaveCSS("font-size", "14px");
      await expect(line).toHaveCSS("line-height", "20px");
      await expect(line).toHaveCSS("letter-spacing", "0.25px");
      await expect(line).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
    });

    test("says how a typed filter narrows the results before the count it announces", async ({
      page,
    }) => {
      await page.goto("/search");
      const field = page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" });
      const status = page.getByRole("main").getByRole("status");

      await field.fill("sample");
      await expect(status).toHaveText(`${String(CATALOG.length)} series found`);
      await field.fill("unread sample");

      await expect(status).toHaveText(
        `Unread only, matching “sample”. ${String(CATALOG.length)} series found`,
      );
    });

    test("stacks nothing found 16px apart, centred 358px under the bar, with a 40px button and at most 320px of hint", async ({
      page,
    }) => {
      await page.addInitScript((inset) => {
        document.addEventListener("DOMContentLoaded", () => {
          for (const edge of ["top", "bottom"]) {
            document.documentElement.style.setProperty(
              `--system-inset-${edge}`,
              `${String(inset)}px`,
            );
          }
        });
      }, SYSTEM_INSET);
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill(NOTHING);
      const icon = page.locator("[data-slot=empty-media]");
      const title = page.getByRole("heading", { name: /^Nothing matches/ });
      const hint = page.getByText("Check the spelling", { exact: false });
      const sources = page.getByRole("button", { name: "Search your sources" });
      const coming = page.getByText("Coming with Browse.");
      await expect(title).toBeVisible();
      const boxes = await Promise.all(
        [icon, title, hint, sources, coming].map((part) => boxOf(part)),
      );
      const [iconBox, , , sourcesBox] = boxes;

      const comingBox = boxes.at(-1);
      const centre =
        ((iconBox?.y ?? 0) + (comingBox?.y ?? 0) + (comingBox?.height ?? 0)) /
        2;
      expect(
        Math.abs(centre - (await barEnd(page)) - NOTHING_CENTRE_UNDER_BAR),
      ).toBeLessThanOrEqual(1);
      for (const [index, below] of boxes.slice(1).entries()) {
        const above = boxes[index];
        expect(below.y - ((above?.y ?? 0) + (above?.height ?? 0))).toBe(
          SECTION_GAP,
        );
      }
      await expect(hint).toHaveCSS(
        "max-width",
        `${String(NOTHING_HINT_WIDTH)}px`,
      );
      expect(sourcesBox?.height).toBe(SOURCES_BUTTON);
      expect((await boxOf(sources.locator("[data-icon], svg"))).width).toBe(
        SOURCES_ICON,
      );
    });

    test("draws a typed filter as a clear outlined chip 4px past its 24px cross", async ({
      page,
    }) => {
      await page.goto("/search");
      const field = page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" });
      await field.fill("unread sample");
      const chip = field
        .locator("xpath=..")
        .getByRole("listitem")
        .filter({ hasText: "Unread" });
      const remove = chip.getByRole("button", {
        name: "Remove the Unread filter",
      });
      const chipBox = await boxOf(chip);
      const removeBox = await boxOf(remove);

      await expect(chip).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(chip).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      expect([removeBox.width, removeBox.height]).toEqual([
        FIELD_CHIP_REMOVE,
        FIELD_CHIP_REMOVE,
      ]);
      expect(
        Math.abs(
          chipBox.x +
            chipBox.width -
            (removeBox.x + removeBox.width) -
            FIELD_CHIP_END,
        ),
      ).toBeLessThanOrEqual(1);
    });

    test("gives each typed filter's 24px cross a 48px target that misses its neighbour's", async ({
      page,
    }) => {
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill("unread started sample");
      const removes = [
        page.getByRole("button", { name: "Remove the Unread filter" }),
        page.getByRole("button", { name: "Remove the Started filter" }),
      ];
      const targets = [];

      for (const remove of removes) {
        const drawn = await boxOf(remove);
        expect([drawn.width, drawn.height]).toEqual([
          FIELD_CHIP_REMOVE,
          FIELD_CHIP_REMOVE,
        ]);
        expect(await targetOf(remove)).toEqual({
          width: TOUCH_TARGET,
          height: TOUCH_TARGET,
        });
        const centre = drawn.x + drawn.width / 2;
        targets.push([centre - TOUCH_TARGET / 2, centre + TOUCH_TARGET / 2]);
      }
      const [first, second] = targets;

      expect(second?.[0] ?? 0).toBeGreaterThanOrEqual(first?.[1] ?? 0);
    });

    test("keeps the start screen still, its bar whole, while the field takes focus and text", async ({
      page,
    }) => {
      await page.addInitScript((inset) => {
        localStorage.setItem(
          "omnileaf.recentSearches",
          JSON.stringify(
            ["harbour gate", "unread manga", "Author A"].map((text) => ({
              text,
              atMs: Date.now(),
            })),
          ),
        );
        document.addEventListener("DOMContentLoaded", () => {
          for (const edge of ["top", "bottom"]) {
            document.documentElement.style.setProperty(
              `--system-inset-${edge}`,
              `${String(inset)}px`,
            );
          }
        });
      }, SYSTEM_INSET);
      await page.goto("/search");
      const field = page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" });
      const scrolled = () =>
        page.evaluate(() =>
          Math.max(
            window.scrollY,
            ...[...document.querySelectorAll("*")].map(
              (element) => element.scrollTop,
            ),
          ),
        );

      const bar = page.locator("[data-search-bar]");

      expect((await boxOf(bar)).height).toBe(SEARCH_BAR_HEIGHT);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollHeight - window.innerHeight,
        ),
      ).toBe(0);
      await field.focus();
      expect(await scrolled()).toBe(0);
      await field.pressSequentially("ha");
      expect(await scrolled()).toBe(0);
    });

    for (const offset of [-TAP_OFF_CENTRE, TAP_OFF_CENTRE]) {
      test(`removes a typed filter from a tap ${String(Math.abs(offset))}px ${offset < 0 ? "above" : "below"} its cross`, async ({
        page,
      }) => {
        await page.goto("/search");
        await page
          .getByRole("main")
          .getByRole("searchbox", { name: "Search your library" })
          .fill("unread sample");
        const remove = page.getByRole("button", {
          name: "Remove the Unread filter",
        });
        const cross = await boxOf(remove);
        const finger = {
          x: cross.x + cross.width / 2,
          y: cross.y + cross.height / 2 + offset,
        };
        const devtools = await page.context().newCDPSession(page);

        await devtools.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [finger],
        });
        await devtools.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });

        await expect(remove).toHaveCount(0);
      });
    }

    test("wraps many typed filters onto 48px rows inside a growing field, with nothing to scroll", async ({
      page,
    }) => {
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill("unread started finished sample");
      const row = page.getByRole("list", { name: "Filters" });
      await expect(row.getByRole("listitem")).toHaveCount(3);

      const sizes = await row.evaluate((list) => ({
        scrollHeight: list.scrollHeight,
        clientHeight: list.clientHeight,
        scrollWidth: list.scrollWidth,
        clientWidth: list.clientWidth,
      }));
      const crosses = await Promise.all(
        (await row.getByRole("button").all()).map((cross) => boxOf(cross)),
      );
      const rowTops = [...new Set(crosses.map((cross) => cross.y))].sort(
        (above, below) => above - below,
      );
      const listBox = await boxOf(row);
      const bar = await boxOf(page.locator("[data-search-bar]"));

      expect(sizes.scrollHeight).toBe(sizes.clientHeight);
      expect(sizes.scrollWidth).toBe(sizes.clientWidth);
      expect(rowTops.length).toBeGreaterThan(1);
      for (const [index, top] of rowTops.slice(1).entries()) {
        expect(top - (rowTops[index] ?? 0)).toBe(TOUCH_TARGET);
      }
      expect((rowTops[0] ?? 0) + FIELD_CHIP_REMOVE / 2 - TOUCH_TARGET / 2).toBe(
        listBox.y,
      );
      expect(listBox.y + listBox.height).toBeLessThanOrEqual(
        bar.y + bar.height,
      );
    });

    test("ends the clear button 4px from the screen's edge", async ({
      page,
    }) => {
      await openSearch(page);
      const clear = await boxOf(
        page
          .locator("[data-search-bar]")
          .getByRole("button", { name: "Clear" }),
      );

      expect((page.viewportSize()?.width ?? 0) - (clear.x + clear.width)).toBe(
        CLEAR_END,
      );
    });

    test("starts each result list under its heading and heads chapter titles 16px under the series", async ({
      page,
    }) => {
      await openSearch(page);
      const seriesHeading = await boxOf(
        sectionHeading(page, /^Series and books/),
      );
      const series = await boxOf(
        page.getByRole("list", { name: "Series found" }),
      );
      const chapters = await boxOf(sectionHeading(page, /^Chapter titles/));

      expect(series.y).toBe(seriesHeading.y + seriesHeading.height);
      expect(chapters.y - (series.y + series.height)).toBe(SECTION_GAP);
    });

    test("ticks the chosen scope with an 18px check 8px in, in the soft accent's ink", async ({
      page,
    }) => {
      const chips = await openSearch(page);
      const everything = chips.getByRole("button", { name: "Everything" });
      const check = await boxOf(everything.locator("svg, [data-icon]"));
      const chip = await boxOf(everything);

      expect(check.width).toBe(CHECK);
      expect(check.x - chip.x).toBe(CHIP_START);
      await expect(everything).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-secondary"),
      );
    });

    test("draws each result as an 88px row across the screen with a 37 by 56 cover", async ({
      page,
    }) => {
      await openSearch(page);
      const result = page
        .getByRole("list", { name: "Series found" })
        .getByRole("listitem")
        .first();
      const row = await boxOf(result);
      const cover = await boxOf(result.locator('[data-slot="list-cover"]'));
      const title = await boxOf(
        result.getByText(CATALOG[0]?.title ?? "", { exact: true }),
      );

      expect([row.x, row.width, row.height]).toEqual([
        0,
        page.viewportSize()?.width ?? 0,
        RESULT_HEIGHT,
      ]);
      expect([
        cover.x,
        Math.round(cover.width),
        Math.round(cover.height),
      ]).toEqual([RESULT_COVER.x, RESULT_COVER.width, RESULT_COVER.height]);
      expect(Math.round(title.x)).toBe(RESULT_TEXT_START);
    });

    test("runs each chapter title row across the screen with its series' 37 by 56 cover, as a series result", async ({
      page,
    }) => {
      await openSearch(page);
      const chapter = page.getByRole("link", { name: /Harbour chapter 1/ });
      const row = await boxOf(chapter);
      const cover = await boxOf(chapter.locator('[data-slot="list-cover"]'));
      const title = await boxOf(chapter.getByText("Harbour chapter 1"));

      expect([row.x, row.width]).toEqual([0, page.viewportSize()?.width ?? 0]);
      expect([
        cover.x,
        Math.round(cover.width),
        Math.round(cover.height),
      ]).toEqual([RESULT_COVER.x, RESULT_COVER.width, RESULT_COVER.height]);
      expect(Math.round(title.x)).toBe(RESULT_TEXT_START);
    });
  },
);

const LONG_CATALOG = sampleSeries(12);

for (const [bar, inset] of [
  ["a gesture bar", 24],
  ["a three-button bar", 48],
  ["the keyboard open", 0],
] as const) {
  test.describe(
    `the library's search above ${bar}, on an Android phone`,
    { tag: "@native" },
    () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: () => ({ series: LONG_CATALOG, next: null }),
          librarySearch: () => ({
            series: foundByTitle(LONG_CATALOG),
            next: null,
          }),
          librarySearchCount: () => LONG_CATALOG.length,
        },
      });

      test.beforeEach(async ({ page, platform }) => {
        test.skip(platform !== "android", "Android's Material search");
        await page.addInitScript((bottom) => {
          document.addEventListener("DOMContentLoaded", () => {
            document.documentElement.style.setProperty(
              "--system-inset-top",
              "24px",
            );
            document.documentElement.style.setProperty(
              "--system-inset-bottom",
              `${String(bottom)}px`,
            );
          });
        }, inset);
      });

      test("leaves the start screen with nothing to scroll", async ({
        page,
      }) => {
        await page.addInitScript(() => {
          localStorage.setItem(
            "omnileaf.recentSearches",
            JSON.stringify(
              ["harbour gate", "unread manga", "Author A"].map((text) => ({
                text,
                atMs: Date.now(),
              })),
            ),
          );
        });
        await page.goto("/search");
        await expect(
          page.getByRole("heading", { name: "Type a filter to narrow" }),
        ).toBeVisible();

        const overflow = await page
          .getByRole("main")
          .evaluate((main) => main.scrollHeight - main.clientHeight);

        expect(overflow).toBe(0);
        expect((await boxOf(page.locator("[data-search-bar]"))).height).toBe(
          SEARCH_BAR_HEIGHT,
        );
      });

      test("scrolls the last result clear of the system bar, keeping its own bar whole and the page still", async ({
        page,
      }) => {
        await page.goto("/search");
        await page
          .getByRole("main")
          .getByRole("searchbox", { name: "Search your library" })
          .fill("sample");
        const results = page.getByRole("list", { name: "Series found" });
        await expect(results.getByRole("listitem").first()).toBeVisible();

        await page.getByRole("main").evaluate((main) => {
          main.scrollTo({ top: main.scrollHeight });
        });
        const last = results
          .getByRole("listitem")
          .filter({ hasText: LONG_CATALOG.at(-1)?.title ?? "" });
        await expect(last).toBeVisible();
        const lastBox = await boxOf(last);
        const height = page.viewportSize()?.height ?? 0;

        expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(height - inset);
        expect((await boxOf(page.locator("[data-search-bar]"))).height).toBe(
          SEARCH_BAR_HEIGHT,
        );
        expect(
          await page.evaluate(
            () => document.documentElement.scrollHeight - window.innerHeight,
          ),
        ).toBe(0);
      });
    },
  );
}

test.describe(
  "a spelling suggestion on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: () => ({ series: CATALOG, next: null }),
        librarySearch: () => ({ series: foundByTitle([]), next: null }),
        librarySearchCount: () => 0,
        librarySearchChapters: () => ({ hits: [], next: null, count: 0 }),
        librarySpellingSuggestion: () => ({
          text: "harbour gate",
          chapterOf: "Sample Series 04",
        }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material search");
    });

    test("fills each line of the hint before wrapping, as wide as its column allows", async ({
      page,
    }) => {
      await page.goto("/search");
      await page
        .getByRole("main")
        .getByRole("searchbox", { name: "Search your library" })
        .fill("harbor gat");
      const hint = page.getByText("Did you mean", { exact: false });
      await expect(hint).toBeVisible();

      const wrap = await hint.evaluate((element) => {
        const words: DOMRect[] = [];
        const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (
          let text = texts.nextNode();
          text !== null;
          text = texts.nextNode()
        ) {
          if (text instanceof Text) {
            for (const word of text.data.matchAll(/\S+/gu)) {
              const range = document.createRange();
              range.setStart(text, word.index);
              range.setEnd(text, word.index + word[0].length);
              words.push(range.getBoundingClientRect());
            }
          }
        }
        const first = words[0];
        const wrapped = words.findIndex(
          (word) => first !== undefined && word.top > first.top + 1,
        );
        return {
          line: (words[wrapped - 1]?.right ?? 0) - (first?.left ?? 0),
          nextWord: words[wrapped]?.width ?? 0,
          column: element.getBoundingClientRect().width,
        };
      });

      expect(wrap.nextWord).toBeGreaterThan(0);
      expect(wrap.line + wrap.nextWord).toBeGreaterThan(wrap.column);
    });
  },
);
