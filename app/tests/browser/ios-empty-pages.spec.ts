import type { Locator, Page } from "@playwright/test";

import { filtersOn } from "../../src/lib/library/library-listing.ts";
import { LIBRARY_TAB_KEY } from "../../src/lib/library/library-tab.svelte.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { MANGA_AND_TEST, UNREAD_ONLY } from "./library-empty.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);
const EMPTY_ICON = 41;
const REGULAR_BUTTON = 34;
const LARGE_BUTTON = 50;
const NARROW = { width: 320, height: 720 };

const HOLDING: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  libraryCategories: () => [...MANGA_AND_TEST],
  categorySeriesCount: () => 0,
};

interface EmptyPage {
  readonly name: string;
  readonly backend: FakeBackend;
  readonly path: string;
  readonly tab?: string;
  readonly title: string;
  readonly icon: string;
  readonly action: string;
  readonly actionHeight: number;
  readonly actionFill: `--${string}`;
}

const PRIMARY = "--native-color-button-primary";
const SECONDARY = "--native-color-button-secondary";

const PAGES: readonly EmptyPage[] = [
  {
    name: "an empty library",
    backend: DEFAULT_BACKEND,
    path: "/",
    title: "Your library is empty",
    icon: "folder",
    action: "Add a folder",
    actionHeight: LARGE_BUTTON,
    actionFill: PRIMARY,
  },
  {
    name: "a library that can't be read",
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => {
        throw new CommandFailure({
          code: "internal",
          message: "the catalog couldn't be read",
        });
      },
    },
    path: "/",
    title: "Couldn’t load your library. Try again later.",
    icon: "circle-alert",
    action: "Try again",
    actionHeight: LARGE_BUTTON,
    actionFill: SECONDARY,
  },
  {
    name: "an empty category",
    backend: HOLDING,
    path: "/",
    tab: "test",
    title: "Nothing in Test yet",
    icon: "folder",
    action: "Add series",
    actionHeight: LARGE_BUTTON,
    actionFill: PRIMARY,
  },
  {
    name: "filters nothing matches",
    backend: {
      ...HOLDING,
      librarySeries: (after, listing) =>
        pagedSeries(() => (filtersOn(listing.filter) === 0 ? LIBRARY : []))(
          after,
          listing,
        ),
      librarySeriesCount: (filter) =>
        filtersOn(filter) === 0 ? LIBRARY.length : 0,
      libraryListing: () => UNREAD_ONLY,
    },
    path: "/",
    title: "No series match these filters",
    icon: "list-filter",
    action: "Clear all filters",
    actionHeight: REGULAR_BUTTON,
    actionFill: SECONDARY,
  },
  {
    name: "a creator without a series",
    backend: { ...DEFAULT_BACKEND, creatorSeries: () => [] },
    path: "/creator/Nobody",
    title: "No series by Nobody in your library",
    icon: "folder-search",
    action: "Back to the library",
    actionHeight: LARGE_BUTTON,
    actionFill: SECONDARY,
  },
];

function empty(page: Page): Locator {
  return page.locator("[data-slot=empty]").filter({ visible: true }).first();
}

async function open(page: Page, { path, tab, title }: EmptyPage) {
  if (tab !== undefined) {
    await page.addInitScript(
      ([key, chosen]) => {
        localStorage.setItem(key, chosen);
      },
      [LIBRARY_TAB_KEY, tab] as const,
    );
  }
  await page.goto(path);
  await expect(empty(page)).toContainText(title);
}

test.describe("an iPhone's empty pages", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's own look");
  });

  for (const shown of PAGES) {
    test.describe(shown.name, () => {
      test.use({ backend: shown.backend });

      test("draws a bare accent glyph over large words", async ({ page }) => {
        await open(page, shown);
        const glyph = empty(page).locator(`[data-icon=${shown.icon}]`);
        const media = empty(page).locator("[data-slot=empty-media]");
        const action = empty(page)
          .getByRole("button", { name: shown.action })
          .or(empty(page).getByRole("link", { name: shown.action }));

        expect((await boxOf(glyph)).width).toBeCloseTo(EMPTY_ICON, 0);
        await expect(glyph).toHaveCSS(
          "color",
          await tokenColour(page, "--color-accent"),
        );
        await expect(media).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(empty(page).getByText(shown.title)).toHaveCSS(
          "font-size",
          "22px",
        );
        expect((await boxOf(action)).height).toBe(shown.actionHeight);
        await expect(action).toHaveCSS(
          "background-color",
          await tokenColour(page, shown.actionFill),
        );
        expect(await accessibilityViolations(page)).toEqual([]);
      });

      test("keeps its words on a narrow iPhone at the largest text", async ({
        page,
      }) => {
        await page.setViewportSize(NARROW);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await open(page, shown);

        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    });
  }
});
