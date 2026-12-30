import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";
import type { WireEntry } from "./history-entries.ts";
import { sampleSeries } from "./series-catalog.ts";
import { foundByTitle } from "./found-series.ts";

const LIBRARY = sampleSeries(6);
const AWAY_SERIES = sampleSeries(1, 7).map((series) => ({
  ...series,
  isConnected: false,
}));
const AWAY_SERIES_ID = AWAY_SERIES[0]?.id ?? "";
const STARTED_AT_MS = 1_790_000_000_000;
const AWAY_BOOK = "0190a3e4-0000-8000-8000-0000000000b1";

const AWAY_ENTRY: WireEntry = {
  book: AWAY_BOOK,
  bookTitle: "Volume 3",
  kind: null,
  numbers: null,
  series: "0190a3e4-0000-8000-8000-000000000004",
  seriesNumber: 4,
  seriesTitle: "Sample Series 0004",
  position: 3,
  cover: null,
  startedAtMs: STARTED_AT_MS,
  utcOffsetMinutes: 0,
  readSeconds: 600,
  readTo: { state: "page", page: 37, pageCount: 192 },
  reading: { state: "started", page: 37 },
  day: { day: Math.floor(STARTED_AT_MS / 86_400_000), readSeconds: 600 },
};

const FOLDER: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Comics",
    location: "/storage/1A2B-3C4D/Comics",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

const PARTLY_AWAY = sampleSeries(1, 8);
const PARTLY_AWAY_ID = PARTLY_AWAY[0]?.id ?? "";
const PARTLY_AWAY_WORDS = "partly";
const BOOK_THERE = "0190a3e4-0000-8000-8000-0000000000b2";

let asked: string[] = [];
let nextBook = AWAY_BOOK;

test.use({
  viewport: { width: MEDIUM_MIN_WIDTH + 300, height: 900 },
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    missingLibraryFolders: () => [FOLDER],
    readingHistory: (_after, of) => ({
      entries: of.kind === "unfinished" ? [AWAY_ENTRY] : [],
      next: null,
    }),
    bookMissingFolder: (book) => (book === AWAY_BOOK ? FOLDER : null),
    librarySearch: (_after, { text }) => ({
      series: foundByTitle(
        text === PARTLY_AWAY_WORDS
          ? PARTLY_AWAY.map((one) => ({ ...one, continuesFrom: nextBook }))
          : AWAY_SERIES,
      ),
      next: null,
    }),
    seriesMissingFolder: (id) => {
      asked.push(`series ${id}`);
      return FOLDER;
    },
    relocateLibraryFolder: (id) => {
      asked.push(`relocate ${id}`);
      return null;
    },
  },
});

function quickOpen(page: Page): Locator {
  return page.getByRole("dialog", { name: "Quick open" });
}

async function openQuickOpen(page: Page, shortcut: string): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem"),
  ).toHaveCount(LIBRARY.length);
  await page.keyboard.press(shortcut);
  await expect(quickOpen(page)).toBeVisible();
}

function describeQuickOpen(shortcut: string): void {
  test.beforeEach(() => {
    asked = [];
    nextBook = AWAY_BOOK;
  });

  test("keeps a book that isn't connected in Continue reading, tagged, and says Enter finds the folder", async ({
    page,
  }) => {
    await openQuickOpen(page, shortcut);

    const continuing = quickOpen(page).getByRole("group", {
      name: "Continue reading",
    });

    await expect(continuing.getByText("Not connected")).toBeVisible();
    await expect(continuing).toContainText("Finds the folder");
  });

  test("finds the folder with Enter instead of opening the reader", async ({
    page,
  }) => {
    await openQuickOpen(page, shortcut);
    await expect(
      quickOpen(page).getByRole("group", { name: "Continue reading" }),
    ).toContainText("Finds the folder");

    await page.keyboard.press("Enter");

    await expect.poll(() => asked).toEqual([`relocate ${FOLDER.folder.id}`]);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("tags a series that isn't connected and finds its folder with Enter", async ({
    page,
  }) => {
    await openQuickOpen(page, shortcut);
    await page.keyboard.type("sample");
    const series = quickOpen(page).getByRole("group", {
      name: "Series",
      exact: true,
    });
    await expect(series.getByText("Not connected")).toBeVisible();
    await expect(series).toContainText("Finds the folder");

    await page.keyboard.press("Enter");

    await expect
      .poll(() => asked)
      .toEqual([`series ${AWAY_SERIES_ID}`, `relocate ${FOLDER.folder.id}`]);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("offers Find the folder among the actions", async ({ page }) => {
    await openQuickOpen(page, shortcut);

    const actions = quickOpen(page).getByRole("group", { name: "Actions" });
    await actions.getByRole("option", { name: /Find the folder/ }).click();

    await expect.poll(() => asked).toEqual([`relocate ${FOLDER.folder.id}`]);
  });

  for (const [place, book, opens] of [
    ["away", AWAY_BOOK, `/series/${PARTLY_AWAY_ID}`],
    ["there", BOOK_THERE, `/read/${BOOK_THERE}`],
  ] as const) {
    test(`opens a series that is partly away at ${opens.split("/")[1] ?? ""} when its next book is ${place}`, async ({
      page,
    }) => {
      nextBook = book;
      await openQuickOpen(page, shortcut);
      await page.keyboard.type(PARTLY_AWAY_WORDS);
      await expect(
        quickOpen(page).getByRole("group", { name: "Series", exact: true }),
      ).toContainText(PARTLY_AWAY[0]?.title ?? "");

      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(opens);
      expect(asked).toEqual([]);
    });
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openQuickOpen(page, shortcut);
      await expect(
        quickOpen(page).getByRole("group", { name: "Continue reading" }),
      ).toContainText("Not connected");

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
}

test.describe(
  "quick open on an Android tablet while a folder is away",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected look");
    });

    describeQuickOpen("Control+k");
  },
);

test.describe("quick open on an iPad while a folder is away", () => {
  test.use({ platform: "ios" });

  describeQuickOpen("Meta+k");
});
