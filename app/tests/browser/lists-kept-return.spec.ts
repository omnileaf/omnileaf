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
import { entry, THURSDAY_EVENING, type WireEntry } from "./history-entries.ts";
import { untilSettled } from "./library-frames.ts";
import {
  NOT_STARTED,
  PAGE_COUNT,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const BOOK_COUNT = 40;
const OPENED = 14;
const FOUND_FAR_DOWN = 29;
const UNREAD = { state: "notStarted" } as const;
const HISTORY = "/history";
const SEARCH = "/search";
const VOLUME = 2;
const VOLUME_PAGE = `/series/${SERIES_ID}/volume/${String(VOLUME)}`;
const CHAPTER_WORD = "stage";
const SERIES_WORD = "sample";
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const SLACK_PX = 2;
const FRAMES_WATCHED = 10;
const SHORT_SCREEN = 600;
const LIBRARY_CHANGED = "library-changed";
const FOUND = sampleSeries(3);

let shelf: FakeShelf;
let reads: HeldReads;
let history: WireEntry[];
let foundChapters: number;

interface ListFrame {
  readonly rows: number;
  readonly isLoading: boolean;
  /** Where the row of the book that was opened is on the screen, or nothing while it isn't drawn there. */
  readonly top: number | null;
}

interface OpenedBook {
  readonly href: string;
  readonly id: string;
  readonly top: number;
}

interface Screen {
  readonly name: string;
  readonly path: string;
  readonly isOffered: (platform: Platform | undefined) => boolean;
  readonly open: (page: Page) => Promise<void>;
}

declare global {
  interface Window {
    __omnileafListFrames?: ListFrame[];
  }
}

const HISTORY_SCREEN: Screen = {
  name: "History",
  path: HISTORY,
  isOffered: () => true,
  open: async (page) => {
    await page.goto(HISTORY);
  },
};

const VOLUME_SCREEN: Screen = {
  name: "a volume's page",
  path: VOLUME_PAGE,
  isOffered: () => true,
  open: async (page) => {
    await page.goto(VOLUME_PAGE);
  },
};

const SEARCH_SCREEN: Screen = {
  name: "Search",
  path: SEARCH,
  isOffered: (platform) => platform === "android" || platform === "macos",
  open: async (page) => {
    await page.goto(SEARCH);
    await page.getByLabel("Search your library").fill(CHAPTER_WORD);
    await expect(rows(page).first()).toBeVisible();
    await page.getByRole("button", { name: "Show all" }).click();
  },
};

const SCREENS = [HISTORY_SCREEN, VOLUME_SCREEN, SEARCH_SCREEN] as const;

function indexOf(id: string): number {
  return shelf.books.findIndex((book) => book.id === id);
}

function readAt(index: number, startedAtMs: number, page: number): WireEntry {
  const read = entry(index + 1, new Date(startedAtMs).toISOString(), {
    state: "page",
    page,
    pageCount: PAGE_COUNT,
  });
  return { ...read, book: shelf.idOf(index), bookTitle: "Volume 1" };
}

/** Takes a book to the top of History, as reading it now does. */
function savePage(id: string, page: number): void {
  const index = indexOf(id);
  if (page === PAGE_COUNT - 1) {
    shelf.finishReading(id);
  } else {
    shelf.readTo(index, page + 1);
  }
  const now = readAt(index, THURSDAY_EVENING.getTime(), page + 1);
  history = [
    page === PAGE_COUNT - 1
      ? { ...now, readTo: { state: "end" }, reading: { state: "read" } }
      : now,
    ...history.filter(({ book }) => book !== id),
  ];
}

function bookAfter(id: string) {
  const index = indexOf(id) + 1;
  const { title } = shelf.books[index] ?? {};
  return title === undefined
    ? null
    : {
        id: shelf.idOf(index),
        title,
        ownTitle: null,
        cover: null,
        reading: UNREAD,
        kind: null,
        numbers: null,
        pageCount: null,
      };
}

const BACKEND = {
  ...DEFAULT_BACKEND,
  readingHistory: async (_after, of) => {
    await answerOnceReleased(reads);
    const matching = of.kind === "books" ? of.matching.toLowerCase() : "";
    return {
      entries: history.filter(({ seriesTitle }) =>
        seriesTitle.toLowerCase().includes(matching),
      ),
      next: null,
    };
  },
  seriesOverview: (id) => shelf.backend().seriesOverview(id),
  seriesVolume: () => ({
    volume: VOLUME,
    folder: null,
    cover: null,
    bookCount: BOOK_COUNT,
    readCount: 0,
    pageCount: null,
    firstPosition: 1,
    upNext: shelf.books[0] ?? null,
  }),
  seriesBooks: async (...asked) => {
    await answerOnceReleased(reads);
    return shelf.backend().seriesBooks(...asked);
  },
  librarySearch: async () => {
    await answerOnceReleased(reads);
    return { series: foundByTitle(FOUND), next: null };
  },
  librarySearchCount: async () => {
    await answerOnceReleased(reads);
    return FOUND.length;
  },
  librarySearchChapters: async ({ text }) => {
    await answerOnceReleased(reads);
    const hits =
      text === CHAPTER_WORD
        ? shelf.books.slice(0, foundChapters).map((book) => ({
            series: SERIES_ID,
            seriesNumber: 1,
            seriesTitle: SERIES_TITLE,
            book: book.id,
            position: book.position,
            title: `Stage chapter ${String(book.position)}`,
            matchedIn: "fileName" as const,
            volume: null,
            file: { kind: "present" as const },
            cover: null,
            isAdult: false,
          }))
        : [];
    return { hits, next: null, count: hits.length };
  },
  openBook: (id) => ({
    ...readerBook(NOT_STARTED),
    id,
    series: SERIES_ID,
    seriesTitle: SERIES_TITLE,
    next: bookAfter(id),
  }),
  pageShown: (id, page) => {
    savePage(id, page);
    return null;
  },
} satisfies FakeBackend;

test.use({
  backend: BACKEND,
  platform: async ({ platform, isMobile }, use) => {
    await use(platform ?? (isMobile ? undefined : "macos"));
  },
});

test.beforeEach(async ({ page }) => {
  shelf = new FakeShelf(Array.from({ length: BOOK_COUNT }, () => UNREAD));
  reads = { isHolding: false, waiting: [] };
  history = Array.from({ length: BOOK_COUNT }, (_, index) =>
    readAt(
      index,
      THURSDAY_EVENING.getTime() - DAY_MS - (index * HOUR_MS) / 10,
      2,
    ),
  );
  foundChapters = BOOK_COUNT;
  await servePages(page);
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.setViewportSize({
    width: page.viewportSize()?.width ?? 0,
    height: SHORT_SCREEN,
  });
});

function main(page: Page): Locator {
  return page.getByRole("main");
}

function rows(page: Page): Locator {
  return main(page)
    .locator(":is(li, tr) a[href^='/read/']")
    .filter({ visible: true });
}

function rowOf(page: Page, { href }: Pick<OpenedBook, "href">): Locator {
  return main(page)
    .locator("li, tr")
    .filter({ has: page.locator(`a[href='${href}']`) })
    .filter({ visible: true })
    .last();
}

async function openBookFrom(page: Page, screen: Screen): Promise<OpenedBook> {
  await screen.open(page);
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
  const href = `/read/${shelf.idOf(OPENED)}`;
  const link = rowOf(page, { href }).locator(`a[href='${href}']`).first();
  await expect
    .poll(async () => {
      if ((await link.count()) === 0) {
        await main(page).evaluate((scroller) => {
          scroller.scrollBy({ top: scroller.clientHeight / 2 });
        });
        await framesPassed(page);
      }
      return link.count();
    })
    .toBe(1);
  await link.evaluate((row) => {
    row.scrollIntoView({ block: "center" });
  });
  await framesPassed(page);
  expect(await scrollTopOf(page)).toBeGreaterThan(0);
  const top = await link.evaluate((row: HTMLElement) => {
    const { top: shownAt } = row.getBoundingClientRect();
    row.click();
    return shownAt;
  });
  await expect(page).toHaveURL(href);
  await waitForTheBook(page);
  return { href, id: shelf.idOf(OPENED), top };
}

function scrollTopOf(page: Page): Promise<number> {
  return main(page).evaluate(({ scrollTop }) => scrollTop);
}

async function finishTheBook(page: Page): Promise<void> {
  await page.keyboard.press("End");
  await expect(
    page.getByRole("img", { name: `Page ${String(PAGE_COUNT)}` }),
  ).toBeVisible();
}

/** Notes every frame drawn once the reader has gone, after it is laid out. */
async function recordFrames(
  page: Page,
  { href }: Pick<OpenedBook, "href">,
): Promise<void> {
  await page.evaluate((opened) => {
    const frames: ListFrame[] = [];
    window.__omnileafListFrames = frames;
    const reader = document.querySelector("main");
    const note = (): void => {
      const screen = document.querySelector("main");
      const shown = screen?.getBoundingClientRect();
      const links = [
        ...(screen?.querySelectorAll<HTMLElement>(
          ":is(li, tr) a[href^='/read/']",
        ) ?? []),
      ].filter((link) => {
        const { height, top, bottom } = link.getBoundingClientRect();
        return (
          shown !== undefined &&
          height > 0 &&
          bottom > shown.top &&
          top < shown.bottom
        );
      });
      frames.push({
        rows: links.length,
        isLoading:
          screen?.querySelector("[role='status'][aria-label^='Loading']") !=
          null,
        top:
          links
            .find((link) => link.getAttribute("href") === opened)
            ?.getBoundingClientRect().top ?? null,
      });
    };
    const { port1: drawn, port2: drawing } = new MessageChannel();
    drawn.onmessage = note;
    const eachFrame = (): void => {
      if (reader?.isConnected === false) {
        drawing.postMessage(undefined);
      }
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
  }, href);
}

function framesNow(page: Page): Promise<ListFrame[]> {
  return page.evaluate(() => window.__omnileafListFrames ?? []);
}

async function severalFramesDrawn(page: Page): Promise<void> {
  const before = (await framesNow(page)).length;
  await expect
    .poll(async () => (await framesNow(page)).length)
    .toBeGreaterThan(before + FRAMES_WATCHED);
}

function distinct(frames: readonly ListFrame[]): ListFrame[] {
  return frames.filter(
    (frame, index) =>
      JSON.stringify(frame) !== JSON.stringify(frames[index - 1]),
  );
}

async function expectEveryFrameWhereItWas(
  page: Page,
  { top }: OpenedBook,
): Promise<void> {
  await untilSettled(
    page,
    () => framesNow(page),
    (frame, first) => frame.rows > 0 && frame.top === first.top,
  );
  const frames = distinct(await framesNow(page));
  expect(
    frames.filter(
      (frame) =>
        frame.isLoading ||
        frame.top === null ||
        Math.abs(frame.top - top) > SLACK_PX,
    ),
    `the book's row was left at ${String(top)}:\n${JSON.stringify(frames)}`,
  ).toEqual([]);
}

async function goBackWithReadsHeld(
  page: Page,
  screen: Screen,
  book: OpenedBook,
): Promise<void> {
  reads.isHolding = true;
  await recordFrames(page, book);
  await page.goBack();
  await expect(page).toHaveURL(screen.path);
  await severalFramesDrawn(page);
}

async function expectNothingKept(page: Page): Promise<void> {
  expect(
    distinct(await framesNow(page)).filter((frame) => frame.rows > 0),
  ).toEqual([]);
}

async function followLinkInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
}

test.describe(
  "coming back from a book to the list it was opened from",
  { tag: "@native" },
  () => {
    for (const screen of SCREENS) {
      test.describe(screen.name, () => {
        test.beforeEach(({ platform }) => {
          test.skip(!screen.isOffered(platform), "opens no book here");
        });

        test("draws its rows where they were from the first frame", async ({
          page,
        }) => {
          const book = await openBookFrom(page, screen);

          await goBackWithReadsHeld(page, screen, book);
          releaseEvery(reads);

          await expectEveryFrameWhereItWas(page, book);
        });

        test("holds them still once the book is finished and the library read again", async ({
          page,
        }) => {
          const book = await openBookFrom(page, screen);
          await finishTheBook(page);

          await goBackWithReadsHeld(page, screen, book);
          releaseEvery(reads);
          await expect
            .poll(async () => (await commandsAsked(page)).unanswered)
            .toBe(0);
          await emitFakeEvent(page, LIBRARY_CHANGED);

          await expectEveryFrameWhereItWas(page, book);
        });

        test("draws nothing it kept once Screenshot mode was turned on", async ({
          page,
          platform,
        }) => {
          const book = await openBookFrom(page, screen);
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

          await goBackWithReadsHeld(page, screen, book);

          await expectNothingKept(page);
          releaseEvery(reads);
        });
      });
    }

    test("says at once in History how far the book was read, on its own row", async ({
      page,
    }) => {
      const book = await openBookFrom(page, HISTORY_SCREEN);
      await finishTheBook(page);

      await goBackWithReadsHeld(page, HISTORY_SCREEN, book);

      await expect(rowOf(page, book)).toContainText("finished", {
        ignoreCase: true,
      });
      releaseEvery(reads);
      await expectEveryFrameWhereItWas(page, book);
      await expect(rowOf(page, book)).toContainText("finished", {
        ignoreCase: true,
      });
    });

    test("puts the book first in History when it is opened afresh", async ({
      page,
    }) => {
      const book = await openBookFrom(page, HISTORY_SCREEN);
      await finishTheBook(page);
      await page.goBack();
      await expect(rowOf(page, book)).toBeInViewport();
      await followLinkInApp(page, "/");
      await expect(page).toHaveURL("/");

      await followLinkInApp(page, HISTORY);

      await expect(rows(page).first()).toHaveAttribute("href", book.href);
      await expect(
        main(page).getByRole("heading", { level: 2 }).first(),
      ).toHaveText("Today");
    });

    for (const { touched, touches } of [
      { touched: "", touches: false },
      { touched: ", even once the list was touched", touches: true },
    ]) {
      test(`adds the next book read above without moving History's rows${touched}`, async ({
        page,
      }) => {
        history = history.filter(({ book }) => book !== shelf.idOf(OPENED + 1));
        const book = await openBookFrom(page, HISTORY_SCREEN);
        await finishTheBook(page);
        savePage(shelf.idOf(OPENED + 1), 3);

        await goBackWithReadsHeld(page, HISTORY_SCREEN, book);
        if (touches) {
          await main(page).dispatchEvent("pointerdown");
        }
        releaseEvery(reads);

        await expect(
          main(page).locator(`a[href='/read/${shelf.idOf(OPENED + 1)}']`),
        ).toBeAttached();
        await expectEveryFrameWhereItWas(page, book);
      });
    }

    test("gathers the next book of a series read the same day at its own row, moving none above it", async ({
      page,
    }) => {
      const nextInSeries = shelf.idOf(OPENED + 1);
      history = history
        .filter(({ book }) => book !== nextInSeries)
        .map((read) => ({ ...read, startedAtMs: read.startedAtMs + DAY_MS }))
        .map((read) => ({
          ...read,
          day: { ...read.day, day: read.day.day + 1 },
        }));
      const book = await openBookFrom(page, HISTORY_SCREEN);
      const { series, seriesTitle } = history[OPENED] ?? {};
      savePage(nextInSeries, 3);
      history = history.map((read) =>
        read.book === nextInSeries && series !== undefined
          ? { ...read, series, seriesTitle: seriesTitle ?? "" }
          : read,
      );
      const above = `/read/${shelf.idOf(OPENED - 1)}`;

      await goBackWithReadsHeld(page, HISTORY_SCREEN, { ...book, href: above });
      const before = await framesNow(page);
      releaseEvery(reads);

      await expect(
        main(page).getByRole("button", {
          name: new RegExp(`^${seriesTitle ?? ""} 2 books`),
        }),
      ).toBeInViewport();
      const top = before.at(0)?.top ?? null;
      expect(top).not.toBeNull();
      await expectEveryFrameWhereItWas(page, { ...book, top: top ?? 0 });
    });

    test("draws nothing it kept of History once a book in it has gone", async ({
      page,
    }) => {
      const book = await openBookFrom(page, HISTORY_SCREEN);
      history = history.filter(({ book: id }) => id !== shelf.idOf(3));
      await emitFakeEvent(page, LIBRARY_CHANGED);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);

      await goBackWithReadsHeld(page, HISTORY_SCREEN, book);

      await expectNothingKept(page);
      releaseEvery(reads);
    });

    test("draws nothing it kept of a search that finds fewer chapters now", async ({
      page,
      platform,
    }) => {
      test.skip(!SEARCH_SCREEN.isOffered(platform), "opens no book here");
      const book = await openBookFrom(page, SEARCH_SCREEN);
      foundChapters -= 1;
      await emitFakeEvent(page, LIBRARY_CHANGED);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);

      await goBackWithReadsHeld(page, SEARCH_SCREEN, book);

      await expectNothingKept(page);
      releaseEvery(reads);
    });

    test("comes back to the words searched for, and draws nothing of them for another search", async ({
      page,
      platform,
    }) => {
      test.skip(!SEARCH_SCREEN.isOffered(platform), "opens no book here");
      const book = await openBookFrom(page, SEARCH_SCREEN);
      await page.goBack();
      const field = page.getByLabel("Search your library");
      await expect(field).toHaveValue(CHAPTER_WORD);
      await expect(rowOf(page, book)).toBeInViewport();
      await page.goForward();
      await waitForTheBook(page);
      reads.isHolding = true;

      await recordFrames(page, book);
      await followLinkInApp(page, `${SEARCH}?q=${SERIES_WORD}`);
      await expect(field).toHaveValue(SERIES_WORD);
      await severalFramesDrawn(page);

      await expectNothingKept(page);
      releaseEvery(reads);
    });

    test("keeps a chapter found in a volume on the screen once Back has closed the search", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "only Android closes the search");
      await VOLUME_SCREEN.open(page);
      const field = main(page).getByRole("searchbox");
      await expect(
        field.or(main(page).getByRole("button", { name: "Find a book" })),
      ).toBeVisible();
      if (!(await field.isVisible())) {
        await main(page).getByRole("button", { name: "Find a book" }).click();
      }
      await field.fill(`v${String(FOUND_FAR_DOWN + 1)}`);
      await expect(rows(page)).toHaveCount(1);
      await framesPassed(page);
      const href = `/read/${shelf.idOf(FOUND_FAR_DOWN)}`;
      const top = await rows(page).evaluate((row: HTMLElement) => {
        const { top: shownAt } = row.getBoundingClientRect();
        row.click();
        return shownAt;
      });
      await expect(page).toHaveURL(href);
      await waitForTheBook(page);
      const book = { href, id: shelf.idOf(FOUND_FAR_DOWN), top };

      await goBackWithReadsHeld(page, VOLUME_SCREEN, book);
      releaseEvery(reads);

      await expectEveryFrameWhereItWas(page, book);
      await expect(rowOf(page, book)).toBeInViewport();
      expect(await rows(page).count()).toBeGreaterThan(1);
    });

    test("draws nothing it kept of another list in History", async ({
      page,
    }) => {
      const book = await openBookFrom(page, VOLUME_SCREEN);
      reads.isHolding = true;

      await recordFrames(page, book);
      await followLinkInApp(page, HISTORY);
      await severalFramesDrawn(page);

      await expectNothingKept(page);
      releaseEvery(reads);
      await expect(rows(page).first()).toBeVisible();
    });
  },
);
