import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  commandsAsked,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import {
  expectEveryFrameWhereItWas,
  expectNothingKept,
  followLinkInApp,
  type OpenedRow,
  recordFrames,
  scrollUntilShown,
  severalFramesDrawn,
} from "./list-frames.ts";
import {
  NOT_STARTED,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SEARCH = "/search";
const LIBRARY = "/";
const WORD = "sample";
const FOUND_COUNT = 40;
const CHAPTER_COUNT = 12;
const PREVIEWED_CHAPTERS = 5;
const OPENED = 24;
const LAST = FOUND_COUNT - 1;
const SHORT_SCREEN = 600;
const LIBRARY_CHANGED = "library-changed";
const SERIES_ROWS = "a[href^='/series/'], [role='option']";

let shelf: FakeShelf;
let reads: HeldReads;
let chapterReads: HeldReads;
let foundCount: number;

const FOUND = sampleSeries(FOUND_COUNT);

const BACKEND = {
  ...DEFAULT_BACKEND,
  seriesOverview: async (id) => ({
    ...(await shelf.backend().seriesOverview(SERIES_ID)),
    id,
    title: FOUND.find((one) => one.id === id)?.title ?? SERIES_TITLE,
  }),
  seriesBooks: (_series, ...asked) =>
    shelf.backend().seriesBooks(SERIES_ID, ...asked),
  librarySearch: async () => {
    await answerOnceReleased(reads);
    return { series: foundByTitle(FOUND.slice(0, foundCount)), next: null };
  },
  librarySearchCount: async () => {
    await answerOnceReleased(reads);
    return foundCount;
  },
  librarySearchChapters: async () => {
    await answerOnceReleased(reads);
    await answerOnceReleased(chapterReads);
    const hits = shelf.books.map((book) => ({
      series: SERIES_ID,
      seriesNumber: 1,
      seriesTitle: SERIES_TITLE,
      book: book.id,
      position: book.position,
      title: `Sample chapter ${String(book.position)}`,
      matchedIn: "fileName" as const,
      volume: null,
      file: { kind: "present" as const },
      cover: null,
      isAdult: false,
    }));
    return { hits, next: null, count: hits.length };
  },
  openBook: (id) => ({
    ...readerBook(NOT_STARTED),
    id,
    series: SERIES_ID,
    seriesTitle: SERIES_TITLE,
    next: null,
  }),
} satisfies FakeBackend;

test.use({
  backend: BACKEND,
  platform: async ({ platform, isMobile }, use) => {
    await use(platform ?? (isMobile ? undefined : "macos"));
  },
});

test.beforeEach(async ({ page, platform }) => {
  test.skip(
    platform === undefined || platform === "linux" || platform === "windows",
    "the way back is followed where the platform has its own look",
  );
  shelf = new FakeShelf(
    Array.from({ length: CHAPTER_COUNT }, () => ({ state: "notStarted" })),
  );
  reads = { isHolding: false, waiting: [] };
  chapterReads = { isHolding: false, waiting: [] };
  foundCount = FOUND_COUNT;
  await servePages(page);
  await page.setViewportSize({
    width: page.viewportSize()?.width ?? 0,
    height: SHORT_SCREEN,
  });
});

function main(page: Page): Locator {
  return page.getByRole("main");
}

function field(page: Page): Locator {
  return page.getByLabel("Search your library");
}

function rows(page: Page): Locator {
  return main(page).locator(SERIES_ROWS);
}

function listsChapters(platform: Platform | undefined): boolean {
  return platform === "android" || platform === "macos";
}

function seriesAt(index: number): {
  readonly id: string;
  readonly href: string;
  readonly title: string;
} {
  const { id = "", title = "" } = FOUND[index] ?? {};
  return { id, href: `/series/${id}`, title };
}

function rowAt(page: Page, index: number): Locator {
  const { id, href } = seriesAt(index);
  return main(page).locator(`a[href='${href}'], [role='option'][id$='${id}']`);
}

async function untilAnswered(page: Page): Promise<void> {
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
}

/** The Library has a field of the same name, which is still there for a moment as Search opens. */
async function openSearchAfresh(page: Page): Promise<void> {
  await followLinkInApp(page, SEARCH);
  await expect(
    page.getByRole("heading", { level: 1, name: "Search", exact: true }),
  ).toBeAttached();
  await expect(field(page)).toHaveCount(1);
}

async function searchFor(page: Page, words: string): Promise<void> {
  await page.goto(LIBRARY);
  await untilAnswered(page);
  await openSearchAfresh(page);
  await field(page).fill(words);
  await expect(rows(page).first()).toBeVisible();
}

async function scrollTo(page: Page, index: number): Promise<void> {
  const row = rowAt(page, index);
  await scrollUntilShown(page, row, {
    hrefs: FOUND.map(({ id }) => `/series/${id}`),
    index,
    listed: SERIES_ROWS,
  });
  await row.evaluate((one) => {
    one.scrollIntoView({ block: "center" });
  });
  await framesPassed(page);
}

/** The address names the series while the screen before it is still drawn, so only its own heading tells that it is there. */
async function untilSeriesDrawn(page: Page, index: number): Promise<void> {
  const { href, title } = seriesAt(index);
  await expect(page).toHaveURL(href);
  await expect(
    main(page).getByRole("heading", { level: 1, name: title, exact: true }),
  ).toBeVisible();
  await untilAnswered(page);
}

/** A press only selects a series on a Mac, where a double press opens it. */
async function openSeriesAt(page: Page, index: number): Promise<OpenedRow> {
  await scrollTo(page, index);
  const { href } = seriesAt(index);
  const top = await rowAt(page, index).evaluate((row: HTMLElement) => {
    const { top: shownAt } = row.getBoundingClientRect();
    row.click();
    row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    return shownAt;
  });
  await untilSeriesDrawn(page, index);
  return { href, top };
}

async function goBackWithReadsHeld(page: Page, opened: OpenedRow) {
  reads.isHolding = true;
  await recordFrames(page, opened, SERIES_ROWS);
  await page.goBack();
  await expect(page).toHaveURL(SEARCH);
  await severalFramesDrawn(page);
}

test.describe(
  "coming back from a series to the search it was found in",
  { tag: "@native" },
  () => {
    test("draws the words and what they found where they were from the first frame", async ({
      page,
    }) => {
      await searchFor(page, WORD);
      const opened = await openSeriesAt(page, OPENED);

      await goBackWithReadsHeld(page, opened);
      await expect(field(page)).toHaveValue(WORD);
      releaseEvery(reads);

      await expectEveryFrameWhereItWas(page, opened);
      await expect(field(page)).toHaveValue(WORD);
    });

    test("keeps the filter and the scope the search was narrowed to", async ({
      page,
    }) => {
      await searchFor(page, `${WORD} unread `);
      const manga = main(page).getByRole("button", {
        name: "Manga",
        exact: true,
      });
      await manga.click();
      await untilAnswered(page);
      const opened = await openSeriesAt(page, OPENED);

      await goBackWithReadsHeld(page, opened);

      await expect(field(page)).toHaveValue(`${WORD} `);
      await expect(
        page.getByRole("button", { name: /unread/i }).first(),
      ).toBeVisible();
      await expect(manga).toHaveAttribute("aria-pressed", "true");
      releaseEvery(reads);
      await expectEveryFrameWhereItWas(page, opened);
    });

    test("keeps every chapter title shown", async ({ page, platform }) => {
      test.skip(!listsChapters(platform), "lists no chapter titles");
      await searchFor(page, WORD);
      await scrollTo(page, LAST);
      await page.getByRole("button", { name: "Show all" }).click();
      const chapters = main(page).locator("li a[href^='/read/']");
      await expect(chapters).toHaveCount(CHAPTER_COUNT);
      const opened = await openSeriesAt(page, LAST);

      await goBackWithReadsHeld(page, opened);

      await expect(chapters).toHaveCount(CHAPTER_COUNT);
      releaseEvery(reads);
      await expectEveryFrameWhereItWas(page, opened);
      await expect(chapters).toHaveCount(CHAPTER_COUNT);
    });

    test("is still there once a book of the series was read", async ({
      page,
    }) => {
      await searchFor(page, WORD);
      const opened = await openSeriesAt(page, OPENED);
      await followLinkInApp(page, `/read/${shelf.idOf(0)}`);
      await expect(page).toHaveURL(`/read/${shelf.idOf(0)}`);
      await waitForTheBook(page);
      await page.goBack();
      await untilSeriesDrawn(page, OPENED);

      await goBackWithReadsHeld(page, opened);
      await expect(field(page)).toHaveValue(WORD);
      releaseEvery(reads);

      await expectEveryFrameWhereItWas(page, opened);
    });

    test("comes back to the words when the series was opened before the chapter titles were in", async ({
      page,
      platform,
    }) => {
      test.skip(!listsChapters(platform), "lists no chapter titles");
      chapterReads.isHolding = true;
      await searchFor(page, WORD);
      await rowAt(page, 0).evaluate((row: HTMLElement) => {
        row.click();
        row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      });
      await expect(page).toHaveURL(seriesAt(0).href);
      releaseEvery(chapterReads);

      await page.goBack();

      await expect(field(page)).toHaveValue(WORD);
      await expect(rows(page).first()).toBeVisible();
      await expect(main(page).locator("li a[href^='/read/']")).toHaveCount(
        PREVIEWED_CHAPTERS,
      );
    });

    test("keeps the words but nothing they found once the library holds other series", async ({
      page,
    }) => {
      await searchFor(page, WORD);
      const opened = await openSeriesAt(page, OPENED);
      foundCount -= 1;
      await emitFakeEvent(page, LIBRARY_CHANGED);
      await untilAnswered(page);

      await goBackWithReadsHeld(page, opened);

      await expectNothingKept(page);
      await expect(field(page)).toHaveValue(WORD);
      releaseEvery(reads);
      await expect(rows(page).first()).toBeVisible();
    });

    test("draws nothing it kept once Screenshot mode was turned on", async ({
      page,
      platform,
    }) => {
      await searchFor(page, WORD);
      const opened = await openSeriesAt(page, OPENED);
      await page.keyboard.press(
        platform === "macos" || platform === "ios"
          ? "Meta+Shift+H"
          : "Control+Shift+H",
      );
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.localStorage.getItem("omnileaf.screenshotMode"),
          ),
        )
        .toMatch(/"on/);

      await goBackWithReadsHeld(page, opened);

      await expectNothingKept(page);
      await expect(field(page)).toHaveValue("");
      releaseEvery(reads);
    });

    test("starts empty when a link leads to Search again", async ({ page }) => {
      await searchFor(page, WORD);
      const opened = await openSeriesAt(page, OPENED);

      await recordFrames(page, opened, SERIES_ROWS);
      await followLinkInApp(page, SEARCH);
      await expect(page).toHaveURL(SEARCH);
      await severalFramesDrawn(page);

      await expectNothingKept(page);
      await expect(field(page)).toHaveValue("");
    });

    test("starts empty when it is opened afresh from the Library", async ({
      page,
    }) => {
      await searchFor(page, WORD);
      await openSeriesAt(page, OPENED);
      await followLinkInApp(page, LIBRARY);
      await expect(page).toHaveURL(LIBRARY);
      await untilAnswered(page);

      await openSearchAfresh(page);

      await expect(field(page)).toHaveValue("");
      await expect(rows(page)).toHaveCount(0);
    });
  },
);
