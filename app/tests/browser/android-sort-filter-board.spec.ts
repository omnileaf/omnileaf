import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryFilterChoices,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  targetOf,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(12);
const CHOICES: LibraryFilterChoices = {
  formats: ["comic", "manga", "book"],
  languages: ["ja", "en", "fr", "de"],
  tags: ["Slice of life", "Seinen", "Sea"],
  ratesAdult: true,
  keepsBookmarks: true,
  smart: ["quickReads", "forgotten", "duplicates"],
};
const SETTING_END = 24;
const TOUCH_TARGET = 48;
const MORE_CHIP_PADDING = 12;
const ROW_GAP = 16;
const HUGGING_PADDING = 16;
const TRANSPARENT = "rgba(0, 0, 0, 0)";

async function openSheet(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toContainText(
    LIBRARY[0]?.title ?? "",
  );
  await page.getByRole("button", { name: /^Sort and filter/ }).click();
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function labelWidthsOf(group: Locator): Promise<number[]> {
  return group.getByRole("radio").evaluateAll((segments) =>
    segments.map((segment) => {
      const range = document.createRange();
      range.selectNodeContents(segment);
      return range.getBoundingClientRect().width;
    }),
  );
}

async function widthsOf(group: Locator): Promise<number[]> {
  return group
    .getByRole("radio")
    .evaluateAll((segments) =>
      segments.map((segment) => segment.getBoundingClientRect().width),
    );
}

test.describe(
  "the sort row, segments and title rule of the library's sort and filter sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: pagedSeries(() => LIBRARY),
        librarySeriesCount: () => LIBRARY.length,
        libraryFilterChoices: () => CHOICES,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material sheet");
    });

    test("ends the sort row 24px from the sheet's edge, as the filter rows do", async ({
      page,
    }) => {
      const sheet = await openSheet(page);

      const [sheetBox, order] = await Promise.all([
        boxOf(sheet),
        boxOf(sheet.getByRole("button", { name: /^Order:/ })),
      ]);

      expect(sheetBox.x + sheetBox.width - (order.x + order.width)).toBeCloseTo(
        SETTING_END,
        0,
      );
    });

    test("ends each chip group 16px above the next setting's name", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const nameOf = (words: string) =>
        sheet.locator("p", { hasText: new RegExp(`^${words}$`, "u") });

      const gaps = await Promise.all(
        [
          ["Format", "Language"],
          ["Language", "Tags"],
        ].map(async ([group = "", next = ""]) => {
          const [chips, name] = await Promise.all([
            boxOf(sheet.getByRole("group", { name: group, exact: true })),
            boxOf(nameOf(next)),
          ]);
          return name.y - (chips.y + chips.height);
        }),
      );

      expect(gaps).toEqual([ROW_GAP, ROW_GAP]);
    });

    test("sets a chosen filter chip's words in the colour that goes on its soft accent fill", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const manga = sheet
        .getByRole("group", { name: "Format", exact: true })
        .getByRole("button", { name: "Manga" });

      await manga.click();

      await expect(manga).toHaveAttribute("aria-pressed", "true");
      await expect(manga).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-secondary"),
      );
    });

    test("gives the order button a 48px touch target round its 40px circle", async ({
      page,
    }) => {
      const sheet = await openSheet(page);

      expect(
        await targetOf(sheet.getByRole("button", { name: /^Order:/ })),
      ).toMatchObject({ width: TOUCH_TARGET, height: TOUCH_TARGET });
    });

    test("closes the sheet with its handle, named Close", async ({ page }) => {
      const sheet = await openSheet(page);

      await sheet
        .locator("[data-sheet-handle]")
        .and(sheet.getByRole("button", { name: "Close", exact: true }))
        .click();

      await expect(sheet).toBeHidden();
    });

    test("names the order button by the order alone", async ({ page }) => {
      const sheet = await openSheet(page);

      await sheet
        .getByRole("button", { name: "Order: A to Z", exact: true })
        .click();

      await expect(
        sheet.getByRole("button", { name: "Order: Z to A", exact: true }),
      ).toBeVisible();
    });

    test("draws the order button as an unfilled outline round Material's one swap arrow", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const order = sheet.getByRole("button", { name: /^Order:/ });

      await expect(order).toHaveCSS("background-color", TRANSPARENT);
      await expect(order.locator("[data-icon='arrow-down-up']")).toHaveCount(1);
      await expect(order.locator("svg")).toHaveCount(0);
    });

    test("gives each Read state segment its label and an equal share of the rest of the row", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const group = sheet.getByRole("radiogroup", { name: "Read state" });

      const [widths, labels] = await Promise.all([
        widthsOf(group),
        labelWidthsOf(group),
      ]);

      const shares = widths.map((width, index) => width - (labels[index] ?? 0));
      const [first = 0] = shares;
      for (const share of shares) {
        expect(share).toBeCloseTo(first, 0);
      }
      expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(8);
    });

    test("rules the title row's foot, not its head, once the settings scroll under it", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const title = sheet.getByRole("heading", { name: "Sort and filter" });
      const head = title.locator("xpath=..");

      await sheet.locator("[data-sheet-body]").evaluate((body) => {
        body.scrollTo({ top: body.scrollHeight / 2 });
      });

      await expect(head).toHaveCSS("border-bottom-width", "1px");
      await expect(head).toHaveCSS("border-top-width", "0px");
    });

    for (const name of ["18+", "Bookmarked"]) {
      test(`hugs ${name}'s segments to their labels and gives its words the rest of the row`, async ({
        page,
      }) => {
        const sheet = await openSheet(page);
        const group = sheet.getByRole("radiogroup", { name, exact: true });
        await group.scrollIntoViewIfNeeded();
        const words = sheet.getByText(name, { exact: true });

        const [widths, labels, groupBox, wordsBox, sheetBox] =
          await Promise.all([
            widthsOf(group),
            labelWidthsOf(group),
            boxOf(group),
            boxOf(words.locator("xpath=..")),
            boxOf(sheet),
          ]);

        widths.forEach((width, index) => {
          expect(width - (labels[index] ?? 0)).toBeCloseTo(
            HUGGING_PADDING * 2,
            0,
          );
        });
        expect(groupBox.x - (wordsBox.x + wordsBox.width)).toBeCloseTo(
          ROW_GAP,
          0,
        );
        expect(
          sheetBox.x + sheetBox.width - (groupBox.x + groupBox.width),
        ).toBeCloseTo(SETTING_END, 0);
      });
    }
  },
);

const FILTERED = {
  ...NEW_LIBRARY_LISTING,
  filter: {
    ...NEW_LIBRARY_LISTING.filter,
    languages: ["ja"],
    tags: ["Sea"],
    smart: ["quickReads" as const],
  },
};
const CLEAR_ALL_HEIGHT = 40;
const CLEAR_ALL_FROM_EDGE = 4;
const BADGE = 16;
const ICON_FOOT = 10;
const BADGE_FROM_END = 4;
const BADGE_FROM_TOP = 6;
const BADGE_TYPE = "11px";
const BADGE_WEIGHT = "500";
const ACTION_HEIGHT = 40;
const ACTION_TYPE = "14px";
const ACTION_ICON = 20;
const NOTE_WIDTH = 320;
const leavesNothing = (filter: { smart: readonly string[] }) =>
  filter.smart.length > 0;

test.describe(
  "the chips and Clear all of the filters in use on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: pagedSeries(() => LIBRARY),
        librarySeriesCount: () => LIBRARY.length,
        libraryFilterChoices: () => CHOICES,
        libraryListing: () => FILTERED,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material chips");
    });

    async function openLibrary(page: Page): Promise<Locator> {
      await page.goto("/");
      await expect(page.getByRole("list", { name: "Series" })).toContainText(
        LIBRARY[0]?.title ?? "",
      );
      return page.getByRole("list", { name: "Filters in use" });
    }

    test("sets Clear all as a 40px text button 4px from the screen's edge, the chips centred beside it", async ({
      page,
    }) => {
      const chips = await openLibrary(page);

      const [clear, chip] = await Promise.all([
        boxOf(page.getByRole("button", { name: "Clear all" })),
        boxOf(chips.getByRole("listitem").first()),
      ]);

      expect(clear.height).toBeCloseTo(CLEAR_ALL_HEIGHT, 0);
      expect(viewportOf(page).width - (clear.x + clear.width)).toBeCloseTo(
        CLEAR_ALL_FROM_EDGE,
        0,
      );
      expect(chip.y + chip.height / 2).toBeCloseTo(
        clear.y + clear.height / 2,
        0,
      );
    });

    test("gives Clear all a 48px touch target", async ({ page }) => {
      await openLibrary(page);

      expect(
        (await targetOf(page.getByRole("button", { name: "Clear all" })))
          .height,
      ).toBeCloseTo(TOUCH_TARGET, 0);
    });

    test("draws each chip as an outline with no fill", async ({ page }) => {
      const chips = await openLibrary(page);

      await expect(chips.getByRole("listitem").first()).toHaveCSS(
        "background-color",
        TRANSPARENT,
      );
    });

    test("folds the filters that do not fit into one chip that reads +1", async ({
      page,
    }) => {
      const chips = await openLibrary(page);

      await expect(
        chips.getByRole("button", { name: /^\d+ more:/ }),
      ).toHaveText("+1");
    });

    async function moreChipDrawn(more: Locator): Promise<{
      readonly start: number;
      readonly end: number;
      readonly words: number;
      readonly width: number;
      readonly height: number;
    }> {
      return more.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const words = range.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
          start: words.left - box.left,
          end: box.right - words.right,
          words: words.width,
          width: box.width,
          height: box.height,
        };
      });
    }

    function expectMoreChipAroundItsWords(
      drawn: Awaited<ReturnType<typeof moreChipDrawn>>,
    ): void {
      expect(drawn.width).toBeCloseTo(
        Math.max(TOUCH_TARGET, drawn.words + 2 * MORE_CHIP_PADDING),
        1,
      );
      expect(drawn.start).toBeCloseTo(drawn.end, 1);
    }

    test("draws the +1 chip 32px tall, 12px either side of its words and at least 48px wide, with a 1px inset outline", async ({
      page,
    }) => {
      const chips = await openLibrary(page);
      const more = chips.getByRole("button", { name: /^\d+ more:/ });

      const drawn = await moreChipDrawn(more);

      expect(drawn.height).toBe(32);
      expectMoreChipAroundItsWords(drawn);
      await expect(more).toHaveCSS("border-top-width", "0px");
      await expect(more).toHaveCSS(
        "box-shadow",
        new RegExp(
          `${RegExp.escape(await tokenColour(page, "--native-color-button-outline-edge"))} 0px 0px 0px 1px inset`,
        ),
      );
    });

    test.describe("at Android's font size 130%", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: pagedSeries(() => LIBRARY),
          librarySeriesCount: () => LIBRARY.length,
          libraryFilterChoices: () => CHOICES,
          libraryListing: () => FILTERED,
          watchSystemFontScale: async (channel) => {
            await channel.send(130);
            return null;
          },
        },
      });

      test("keeps the +N chip 12px either side of its words and at least 48px wide", async ({
        page,
      }) => {
        const chips = await openLibrary(page);
        await page.addStyleTag({
          content: "html { text-size-adjust: 130%; }",
        });
        const more = chips.getByRole("button", { name: /^\d+ more:/ });

        const drawn = await moreChipDrawn(more);

        expectMoreChipAroundItsWords(drawn);
      });
    });

    test("names a chip's cross for the filter it removes", async ({ page }) => {
      const chips = await openLibrary(page);

      await expect(
        chips.getByRole("button", {
          name: "Remove the Japanese filter",
          exact: true,
        }),
      ).toBeVisible();
    });

    test("names the +1 chip by its count, the filter it holds and what it opens", async ({
      page,
    }) => {
      const chips = await openLibrary(page);

      await expect(
        chips.getByRole("button", {
          name: "1 more: Quick reads. Opens Sort and filter",
          exact: true,
        }),
      ).toHaveText("+1");
    });

    test.describe("with a long tag", () => {
      const longTag =
        "Sample tag with a long name from the reading collection".repeat(3);

      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: pagedSeries(() => LIBRARY),
          librarySeriesCount: () => LIBRARY.length,
          libraryFilterChoices: () => ({ ...CHOICES, tags: [longTag] }),
          libraryListing: () => ({
            ...FILTERED,
            filter: { ...FILTERED.filter, languages: [], tags: [longTag] },
          }),
          watchSystemFontScale: async (channel) => {
            await channel.send(130);
            return null;
          },
        },
      });

      test("keeps the Library from scrolling sideways when a long tag is folded", async ({
        page,
      }) => {
        const chips = await openLibrary(page);
        await page.addStyleTag({ content: "html { text-size-adjust: 130%; }" });
        const folded = chips.getByRole("button", { name: /^2 more:/ });
        await expect(folded).toHaveAttribute("aria-label", new RegExp(longTag));

        const sideways = await page
          .getByRole("main")
          .evaluate((main) => main.scrollWidth - main.clientWidth);

        expect(sideways).toBe(0);
        await folded.tap();
        await expect(
          page.getByRole("dialog", { name: "Sort and filter" }),
        ).toBeVisible();
      });
    });

    test("counts the filters on in Material's 16px error badge, 4px in from the button's end and 6px down from its top", async ({
      page,
    }) => {
      await openLibrary(page);
      const button = page.getByRole("button", {
        name: "Sort and filter, 3 filters on",
      });
      const badge = button.getByText("3", { exact: true });

      const [buttonBox, badgeBox, fill, text] = await Promise.all([
        boxOf(button),
        boxOf(badge),
        tokenColour(page, "--native-color-bar-badge"),
        tokenColour(page, "--native-color-on-bar-badge"),
      ]);

      expect([badgeBox.width, badgeBox.height]).toEqual([BADGE, BADGE]);
      expect(
        buttonBox.x + buttonBox.width - (badgeBox.x + badgeBox.width),
      ).toBeCloseTo(BADGE_FROM_END, 0);
      expect(badgeBox.y - buttonBox.y).toBeCloseTo(BADGE_FROM_TOP, 0);
      await expect(badge).toHaveCSS("background-color", fill);
      await expect(badge).toHaveCSS("color", text);
      await expect(badge).toHaveCSS("font-size", BADGE_TYPE);
      await expect(badge).toHaveCSS("font-weight", BADGE_WEIGHT);
    });

    test("keeps the count of filters in its button and the foot of the icon in sight at the largest text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openLibrary(page);
      const button = page.getByRole("button", {
        name: "Sort and filter, 3 filters on",
      });

      const [buttonBox, icon, badge] = await Promise.all([
        boxOf(button),
        boxOf(button.locator("svg, [data-icon]")),
        boxOf(button.getByText("3", { exact: true })),
      ]);

      expect(badge.x + badge.width).toBeLessThanOrEqual(
        buttonBox.x + buttonBox.width + 0.5,
      );
      expect(icon.y + icon.height - (badge.y + badge.height)).toBeCloseTo(
        ICON_FOOT,
        0,
      );
    });
  },
);

test.describe(
  "the words, measure and Clear all filters of no series matching the filters on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: (
          after: Parameters<ReturnType<typeof pagedSeries>>[0],
          listing: Parameters<ReturnType<typeof pagedSeries>>[1],
        ) =>
          pagedSeries(() => (leavesNothing(listing.filter) ? [] : LIBRARY))(
            after,
            listing,
          ),
        librarySeriesCount: (filter: { smart: readonly string[] }) =>
          leavesNothing(filter) ? 0 : LIBRARY.length,
        libraryFilterChoices: () => CHOICES,
        libraryListing: () => FILTERED,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material empty state");
    });

    function noMatches(page: Page): Locator {
      return page.getByRole("region", {
        name: "No series match these filters",
      });
    }

    test("says the library has not changed with a typographic apostrophe", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(noMatches(page)).toContainText(
        "Your library hasn’t changed.",
      );
    });

    test("offers Clear all filters as a 40px outlined button in the muted colour with a 20px cross", async ({
      page,
    }) => {
      await page.goto("/");
      const clear = noMatches(page).getByRole("button", {
        name: "Clear all filters",
      });

      const [box, icon] = await Promise.all([
        boxOf(clear),
        boxOf(clear.locator("[data-icon='x']")),
      ]);

      expect(box.height).toBeCloseTo(ACTION_HEIGHT, 0);
      expect(icon.width).toBeCloseTo(ACTION_ICON, 0);
      await expect(clear).toHaveCSS("background-color", TRANSPARENT);
      await expect(clear).toHaveCSS("font-size", ACTION_TYPE);
      await expect(clear).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
    });

    test("gives Clear all filters a 48px touch target round its 40px outline", async ({
      page,
    }) => {
      await page.goto("/");
      const clear = noMatches(page).getByRole("button", {
        name: "Clear all filters",
      });
      await expect(clear).toBeVisible();

      expect((await boxOf(clear)).height).toBeCloseTo(ACTION_HEIGHT, 0);
      expect((await targetOf(clear)).height).toBeCloseTo(TOUCH_TARGET, 0);
    });

    test("centres its words on a 320px measure and itself between the chips and the navigation bar", async ({
      page,
    }) => {
      await page.goto("/");
      const region = noMatches(page);
      await expect(region).toBeVisible();

      const [note, icon, clear, chips, bar] = await Promise.all([
        boxOf(region.locator('[data-slot="empty-description"]')),
        boxOf(region.locator("svg, [data-icon]").first()),
        boxOf(region.getByRole("button", { name: "Clear all filters" })),
        boxOf(page.getByRole("button", { name: "Clear all", exact: true })),
        boxOf(page.getByRole("navigation", { name: "Main" })),
      ]);

      expect(note.width).toBeCloseTo(NOTE_WIDTH, 0);
      expect(note.x + note.width / 2).toBeCloseTo(
        viewportOf(page).width / 2,
        0,
      );
      const chipsRowEnd = chips.y + chips.height + 8;
      expect(icon.y - chipsRowEnd).toBeCloseTo(
        bar.y - (clear.y + clear.height),
        0,
      );
    });
  },
);

const HINT_UNDER_NAME = 2;
const CHOICES_UNDER_HINT = 8;
const NAMING_NO_WRITER = LIBRARY.slice(0, 2);

test.describe(
  "Group by's spacing and the no-creator line on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: pagedSeries(() => LIBRARY),
        librarySeriesCount: () => LIBRARY.length,
        libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" }),
        libraryWriters: () => ({ writers: [], next: null }),
        writerlessSeries: pagedSeries(() => NAMING_NO_WRITER),
        writerlessSeriesCount: () => NAMING_NO_WRITER.length,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material sheet");
    });

    test("sets Group by's hint 2px under its name and its choices 8px under the hint", async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "View options" }).click();
      const sheet = page.getByRole("dialog", { name: "View options" });
      await settle(sheet);

      const [name, hint, choices] = await Promise.all([
        boxOf(sheet.getByText("Group by", { exact: true })),
        boxOf(sheet.getByText("A series with two writers shows under both.")),
        boxOf(sheet.getByRole("radiogroup", { name: "Group by" })),
      ]);

      expect(hint.y - (name.y + name.height)).toBeCloseTo(HINT_UNDER_NAME, 0);
      expect(choices.y - (hint.y + hint.height)).toBeCloseTo(
        CHOICES_UNDER_HINT,
        0,
      );
    });

    test("points to Edit details under the series that name no writer", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(
        page.getByRole("region", { name: "No creator in the files" }),
      ).toContainText("2 series · add one in Edit details");
    });
  },
);
