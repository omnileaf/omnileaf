import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  SeriesDetails,
} from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  openLongStrip,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import {
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
  type WireBook,
} from "./series-shelf.ts";

const LIBRARY = sampleSeries(6);
const DRAWN_TOP = 72;
const SHARED_TOP = 60;
const CATEGORIES = [{ id: "manga", name: "Manga" }] as LibraryCategory[];
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: "", edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

const LIBRARY_BACKEND = {
  ...new FakeShelf([{ state: "notStarted" }]).backend(),
  librarySeries: () => ({ series: LIBRARY, next: null }),
  librarySeriesCount: () => LIBRARY.length,
  libraryCategories: () => [...CATEGORIES],
  categorySeriesCount: () => 1,
  libraryTags: () => [{ name: "Seinen", seriesCount: 1 }],
  keepsDetailEdits: () => true,
  seriesDetails: () => DETAILS,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
};

async function shown(page: Page, name: string): Promise<Locator> {
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function openSortAndFilter(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("button", { name: /^Sort and filter/ }).click();
  return shown(page, "Sort and filter");
}

async function openViewOptions(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("button", { name: "View options" }).click();
  return shown(page, "View options");
}

async function openCategoriesAndTags(page: Page): Promise<Locator> {
  await page.goto("/");
  const list = page.getByRole("list", { name: "Series" });
  await expect(list.getByRole("listitem").nth(1)).toBeVisible();
  await selectByLongPress(page, list.getByRole("listitem").nth(1));
  await page
    .getByRole("group", { name: "Selected series" })
    .getByRole("button", { name: "Categories" })
    .click();
  return shown(page, "Categories and tags");
}

const DRAWN_AT_72 = [
  {
    name: "Sort and filter",
    open: openSortAndFilter,
    last: (sheet: Locator) =>
      sheet.getByRole("button", { name: /^Show \d+ series$/ }),
  },
  {
    name: "View options",
    open: openViewOptions,
    last: (sheet: Locator) => sheet.getByRole("switch").last(),
  },
  {
    name: "Categories and tags",
    open: openCategoriesAndTags,
    last: (sheet: Locator) =>
      sheet.getByRole("button", { name: "Done", exact: true }),
  },
] as const;

test.describe(
  "the large sheets' tops on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: LIBRARY_BACKEND });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's large sheets");
    });

    for (const { name, open } of DRAWN_AT_72) {
      test(`starts ${name} 72px from the top, as the boards draw it`, async ({
        page,
      }) => {
        const sheet = await open(page);

        expect((await boxOf(sheet)).y).toBeCloseTo(DRAWN_TOP, 0);
      });
    }

    for (const { name, open, last } of DRAWN_AT_72) {
      test(`brings ${name}'s last control fully on screen at the largest text size`, async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        const sheet = await open(page);
        const control = last(sheet);
        await control.scrollIntoViewIfNeeded();

        const button = await boxOf(control);

        expect(button.y + button.height).toBeLessThanOrEqual(
          viewportOf(page).height,
        );
      });
    }

    test("leaves New category's sheet at the shared top", async ({ page }) => {
      await page.goto("/settings/library/tabs");
      await page.getByRole("button", { name: "New category" }).click();

      const sheet = await shown(page, "New category");

      expect((await boxOf(sheet)).y).toBeCloseTo(SHARED_TOP, 0);
    });

    test("leaves Rename tag's sheet at the shared top", async ({ page }) => {
      await page.goto("/settings/library/tags");
      await page.getByRole("button", { name: "Rename Seinen" }).click();

      const sheet = await shown(page, "Rename Seinen");

      expect((await boxOf(sheet)).y).toBeCloseTo(SHARED_TOP, 0);
    });

    test("leaves Edit details a full screen with its title in the top bar", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      await page
        .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
        .click();
      await page.getByRole("menuitem", { name: "Edit details…" }).click();
      const title = page.getByRole("heading", { name: "Edit details" });
      await expect(title).toBeVisible();

      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect((await boxOf(title)).y).toBeLessThan(SHARED_TOP);
    });
  },
);

test.describe(
  "the reader's Reading settings sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's large sheets");
    });

    test("leaves Reading settings fitted to its rows from the bottom, below the large sheets' top", async ({
      page,
    }) => {
      await openLongStrip(page);
      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .click();

      const sheet = await shown(page, "Reading settings");

      const box = await boxOf(sheet);
      expect(box.y).toBeGreaterThan(DRAWN_TOP);
      expect(box.y + box.height).toBeCloseTo(viewportOf(page).height, 0);
    });
  },
);

const JUMP_TO_A_BOOK_TOP = 80;

function bookAt(index: number): WireBook {
  return {
    id: `0190a3e4-0000-8000-8000-0000000000${(0xb0 + index).toString(16)}`,
    position: index + 1,
    title: `${BOOK_SERIES_TITLE} v${String(index + 1).padStart(2, "0")}`,
    addedAtMs: 0,
    reading: { state: "notStarted" },
    pageCount: 30,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: null,
    cover: null,
  };
}

test.describe(
  "the reader's Jump to a book sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        seriesBooks: () => ({
          books: [0, 1, 2, 3].map((index) => bookAt(index)),
          next: null,
        }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's large sheets");
    });

    test("leaves Jump to a book where it opens", async ({ page }) => {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
      ).toBeAttached();
      await page
        .locator("main > header")
        .getByRole("button", { name: "Jump to a book" })
        .click();

      const sheet = await shown(page, "Jump to a book");

      expect((await boxOf(sheet)).y).toBeCloseTo(JUMP_TO_A_BOOK_TOP, 0);
    });
  },
);
