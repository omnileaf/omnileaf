import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { BackSwipes } from "./back-swipe.ts";
import {
  commandsAsked,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { entry, type WireEntry } from "./history-entries.ts";
import { answeringLikeAPhone, untilSettled } from "./library-frames.ts";
import {
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  pressControl,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { turnToUpNext } from "./reader-up-next-turn.ts";
import { sampleSeries } from "./series-catalog.ts";
import {
  BOOKS_PER_PAGE,
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
  type SeriesDetails,
} from "./series-shelf.ts";

const LIBRARY = "/";
const HISTORY = "/history";
const SERIES_PAGE = `/series/${SERIES_ID}`;
const UNREAD = { state: "notStarted" } as const;
const READ = { state: "read" } as const;
const BOOK_COUNT = 2.5 * BOOKS_PER_PAGE;
const SERIES_DOWN = 700;
const SERIES_IN_LIBRARY = 80;
const BOOKS_IN_HISTORY = 40;
const BOOK_ON_SCREEN = 6;
const SHORT_BOOK_COUNT = 40;
const BOOK_IN_THE_MIDDLE = 12;
const BOOK_FAR_DOWN = 59;
const FRAMES_WATCHED = 10;
const LONG_SUMMARY =
  "A keeper of a lantern walks the shore each night and writes down every ship that passes. ".repeat(
    8,
  );
const SLACK_PX = 2;
const LIBRARY_CHANGED = "library-changed";
const PAST_HALFWAY = 0.7;

let shelf = shelfOfBooks();
const backSwipes = new BackSwipes();
let seriesReads: HeldReads = { isHolding: false, waiting: [] };
let saves: HeldReads = { isHolding: false, waiting: [] };
const lastPages = new Map<string, number>();
let isSeriesGone = false;

interface SeriesFrame {
  readonly isSeriesShown: boolean;
  /** Where the row of the book that was opened is on the screen, or nothing while it isn't drawn there. */
  readonly bookTop: number | null;
}

interface OpenedBook {
  readonly href: string;
  readonly id: string;
  readonly top: number;
}

declare global {
  interface Window {
    __omnileafSeriesFrames?: SeriesFrame[];
  }
}

interface WayBack {
  readonly way: string;
  readonly isOffered: (
    platform: Platform | undefined,
    hasTouch: boolean,
  ) => boolean;
  readonly goBack: (page: Page) => Promise<unknown>;
}

const WAYS_BACK: readonly WayBack[] = [
  {
    way: "the system's Back",
    isOffered: () => true,
    goBack: (page) => page.goBack(),
  },
  {
    way: "the reader's own Back",
    isOffered: () => true,
    goBack: tapReaderBack,
  },
  {
    way: "the iPhone's edge swipe",
    isOffered: (platform) => platform === "ios",
    goBack: async () => {
      await backSwipes.send(
        { kind: "moved", progress: PAST_HALFWAY },
        { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
      );
    },
  },
  {
    way: "Up next's Back to the series",
    isOffered: () => true,
    goBack: async (page) => {
      await finishTheBook(page);
      await turnToUpNext(page);
      await page
        .getByRole("link", { name: "Back to the series", exact: true })
        .click();
    },
  },
  {
    way: "the series' name over the book",
    isOffered: (_, hasTouch) => !hasTouch,
    goBack: tapSeriesName,
  },
  {
    way: "the series' name over Up next",
    isOffered: (_, hasTouch) => !hasTouch,
    goBack: async (page) => {
      await finishTheBook(page);
      await turnToUpNext(page);
      await tapSeriesName(page);
    },
  },
  {
    way: "Escape",
    isOffered: (_, hasTouch) => !hasTouch,
    goBack: (page) => page.keyboard.press("Escape"),
  },
];

function shelfOfBooks(details: Partial<SeriesDetails> = {}): FakeShelf {
  return new FakeShelf(
    Array.from({ length: BOOK_COUNT }, () => UNREAD),
    details,
  );
}

function shelfReadBut(unread: (index: number) => boolean): FakeShelf {
  return new FakeShelf(
    Array.from({ length: SHORT_BOOK_COUNT }, (_, index) =>
      unread(index) ? UNREAD : READ,
    ),
  );
}

function indexOf(id: string): number {
  return shelf.books.findIndex((book) => book.id === id);
}

function bookAfter(id: string) {
  const index = indexOf(id) + 1;
  return index < shelf.books.length
    ? { ...NEXT_BOOK, id: shelf.idOf(index), title: shelf.titleOf(index) }
    : null;
}

function savePage(id: string, page: number): void {
  if (page === PAGE_COUNT - 1) {
    shelf.finishReading(id);
  } else {
    shelf.readTo(indexOf(id), page + 1);
  }
}

function booksRead(): WireEntry[] {
  return Array.from({ length: BOOKS_IN_HISTORY }, (_, index) =>
    entry(index + 1, "2026-10-08T21:00:00Z", { state: "end" }),
  );
}

const BACKEND = answeringLikeAPhone({
  ...DEFAULT_BACKEND,
  librarySeries: () => ({
    series: sampleSeries(SERIES_IN_LIBRARY).map((series, index) =>
      index === 0 ? { ...series, id: SERIES_ID, title: SERIES_TITLE } : series,
    ),
    next: null,
  }),
  librarySeriesCount: () => SERIES_IN_LIBRARY,
  readingHistory: () => ({ entries: booksRead(), next: null }),
  seriesOverview: async (id) => {
    await answerOnceReleased(seriesReads);
    if (isSeriesGone) {
      return DEFAULT_BACKEND.seriesOverview(id);
    }
    return shelf.backend().seriesOverview(id);
  },
  seriesBooks: async (...asked) => {
    await answerOnceReleased(seriesReads);
    return shelf.backend().seriesBooks(...asked);
  },
  openBook: (id) => ({
    ...readerBook(NOT_STARTED),
    id,
    series: SERIES_ID,
    seriesTitle: SERIES_TITLE,
    next: bookAfter(id),
  }),
  pageShown: (id, page) => {
    if (saves.isHolding) {
      lastPages.set(id, page);
    } else {
      savePage(id, page);
    }
    return null;
  },
  closeBook: async (id) => {
    const page = lastPages.get(id);
    if (page !== undefined) {
      await answerOnceReleased(saves);
      savePage(id, page);
    }
    return null;
  },
  watchBackSwipes: backSwipes.watch,
} satisfies FakeBackend);

test.use({ backend: BACKEND });

test.beforeEach(async ({ page }) => {
  shelf = shelfOfBooks();
  backSwipes.forget();
  seriesReads = { isHolding: false, waiting: [] };
  saves = { isHolding: false, waiting: [] };
  lastPages.clear();
  isSeriesGone = false;
  await servePages(page);
});

function main(page: Page): Locator {
  return page.getByRole("main");
}

function booksIn(page: Page): Locator {
  return main(page).locator("a[href^='/read/']").filter({ visible: true });
}

async function openSeriesFromTheLibrary(page: Page): Promise<void> {
  await main(page)
    .locator(`a[href='${SERIES_PAGE}']`)
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(SERIES_PAGE);
  await expect(booksIn(page).nth(1)).toBeVisible();
}

async function openTheSeries(page: Page): Promise<void> {
  await page.goto(LIBRARY);
  await openSeriesFromTheLibrary(page);
}

function scrollTopOf(page: Page): Promise<number> {
  return main(page).evaluate((scroller) => scroller.scrollTop);
}

async function scrollDownTo(page: Page, top: number): Promise<number> {
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
  await expect
    .poll(() =>
      main(page).evaluate((scroller, to) => {
        scroller.scrollTo({ top: to });
        return scroller.scrollTop;
      }, top),
    )
    .toBeGreaterThanOrEqual(top - SLACK_PX);
  return scrollTopOf(page);
}

function bookInView(page: Page): Promise<string | undefined> {
  return main(page).evaluate((scroller) => {
    const shown = scroller.getBoundingClientRect();
    return [
      ...scroller.querySelectorAll<HTMLAnchorElement>("a[href^='/read/']"),
    ]
      .find((link) => {
        const box = link.getBoundingClientRect();
        return (
          box.height > 0 &&
          box.top > shown.top + shown.height / 3 &&
          box.bottom < shown.bottom
        );
      })
      ?.getAttribute("href")
      ?.toString();
  });
}

async function openTheBookInView(page: Page): Promise<OpenedBook> {
  await expect
    .poll(() => bookInView(page), { message: "no book in view" })
    .toBeDefined();
  return openFromItsRow(page, (await bookInView(page)) ?? "");
}

function rowLink(page: Page, href: string): Locator {
  return booksIn(page).and(page.locator(`:is(li, tr) [href='${href}']`));
}

async function openFromItsRow(page: Page, href: string): Promise<OpenedBook> {
  const link = rowLink(page, href).first();
  const top = await link.evaluate((row: HTMLElement) => {
    const { top: shownAt } = row.getBoundingClientRect();
    row.click();
    return shownAt;
  });
  await expect(page).toHaveURL(href);
  await waitForTheBook(page);
  return { href, id: href.replace("/read/", ""), top };
}

function bookInTheMiddle(page: Page, href: string): Promise<boolean> {
  return rowLink(page, href).evaluateAll((rows) => {
    const box = rows[0]?.getBoundingClientRect();
    const middle = window.innerHeight / 2;
    return (
      box !== undefined &&
      Math.abs(box.top + box.height / 2 - middle) < window.innerHeight / 4
    );
  });
}

/** Scrolls once to where the book's row stands, or will by the rows drawn now, since stepping down to it waits for frames at every step and a busy browser can take a second over each. */
async function scrollToTheMiddle(page: Page, index: number): Promise<void> {
  const hrefs = shelf.books.map(({ id }) => `/read/${id}`);
  await main(page).evaluate(
    (scroller, [books, wanted]) => {
      const drawn = [
        ...scroller.querySelectorAll(":is(li, tr) a[href^='/read/']"),
      ]
        .map((link) => ({
          at: books.indexOf(link.getAttribute("href") ?? ""),
          box: link.getBoundingClientRect(),
        }))
        .filter(({ at, box }) => at !== -1 && box.height > 0);
      const first = drawn[0];
      const last = drawn.at(-1);
      if (first === undefined || last === undefined) {
        return;
      }
      const rowHeight =
        (last.box.top - first.box.top) / Math.max(last.at - first.at, 1);
      const { top, height } =
        drawn.find(({ at }) => at === wanted)?.box ??
        new DOMRect(
          0,
          first.box.top + (wanted - first.at) * rowHeight,
          0,
          first.box.height,
        );
      scroller.scrollBy({ top: top + height / 2 - window.innerHeight / 2 });
    },
    [hrefs, index] as const,
  );
}

async function openBookAt(page: Page, index: number): Promise<OpenedBook> {
  const href = `/read/${shelf.idOf(index)}`;
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);
  await expect
    .poll(async () => {
      await scrollToTheMiddle(page, index);
      await framesPassed(page);
      return bookInTheMiddle(page, href);
    })
    .toBe(true);
  return openFromItsRow(page, href);
}

async function finishTheBook(page: Page): Promise<void> {
  await page.keyboard.press("End");
  await expect(
    page.getByRole("img", { name: `Page ${String(PAGE_COUNT)}` }),
  ).toBeVisible();
}

async function tapSeriesName(page: Page): Promise<void> {
  await pressControl(
    page
      .getByRole("link", { name: SERIES_TITLE, exact: true })
      .filter({ visible: true }),
  );
}

function continueCard(page: Page): Locator {
  return main(page)
    .getByRole("region")
    .filter({ has: page.getByRole("progressbar", { includeHidden: true }) })
    .last();
}

async function tapReaderBack(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("link", { name: `Back to ${SERIES_TITLE}`, exact: true }),
  );
}

/**
 * Notes every frame drawn once the reader has gone, both as laid out inside the frame and in a task after it, so neither a frame put right later nor one drawn wrong late goes unseen.
 * The observer watches the deepest element on the page, so it holds back no other observer's turn in the frame.
 */
async function recordFrames(page: Page, { href }: OpenedBook): Promise<void> {
  await page.evaluate(
    ([opened, title]) => {
      const frames: SeriesFrame[] = [];
      window.__omnileafSeriesFrames = frames;
      const reader = document.querySelector("main");
      let deepest = document.createElement("div");
      deepest.style.cssText = "position: fixed; pointer-events: none;";
      document.body.append(deepest);
      for (let depth = 0; depth < 60; depth += 1) {
        const inner = document.createElement("div");
        deepest.append(inner);
        deepest = inner;
      }
      const note = (): void => {
        const screen = document.querySelector("main");
        const shown = screen?.getBoundingClientRect();
        const tops = [
          ...(screen?.querySelectorAll(`:is(li, tr) a[href='${opened}']`) ??
            []),
        ]
          .map((link) => link.getBoundingClientRect())
          .filter(
            ({ height, top, bottom }) =>
              shown !== undefined &&
              height > 0 &&
              bottom > shown.top &&
              top < shown.bottom,
          )
          .map(({ top }) => top);
        frames.push({
          isSeriesShown:
            screen?.querySelector("h1")?.textContent.trim() === title,
          bookTop: tops[0] ?? null,
        });
      };
      const { port1: drawn, port2: drawing } = new MessageChannel();
      drawn.onmessage = note;
      const eachFrame = (): void => {
        if (reader?.isConnected === false) {
          const laidOut = new ResizeObserver(() => {
            laidOut.disconnect();
            note();
          });
          laidOut.observe(deepest);
          drawing.postMessage(undefined);
        }
        requestAnimationFrame(eachFrame);
      };
      requestAnimationFrame(eachFrame);
    },
    [href, SERIES_TITLE] as const,
  );
}

function rowOf(page: Page, { href }: OpenedBook): Locator {
  return main(page)
    .locator("li, tr")
    .filter({ has: page.locator(`a[href='${href}']`) })
    .filter({ visible: true })
    .first();
}

function framesNow(page: Page): Promise<SeriesFrame[]> {
  return page.evaluate(() => window.__omnileafSeriesFrames ?? []);
}

async function severalFramesDrawn(page: Page): Promise<void> {
  const before = (await framesNow(page)).length;
  await expect
    .poll(async () => (await framesNow(page)).length)
    .toBeGreaterThan(before + FRAMES_WATCHED);
}

async function framesOfTheSeries(page: Page): Promise<SeriesFrame[]> {
  await untilSettled(
    page,
    () => framesNow(page),
    (frame, first) => frame.isSeriesShown && frame.bookTop === first.bookTop,
  );
  return framesNow(page);
}

function distinct(frames: readonly SeriesFrame[]): SeriesFrame[] {
  return frames.filter(
    (frame, index) =>
      JSON.stringify(frame) !== JSON.stringify(frames[index - 1]),
  );
}

async function expectEveryFrameWhereItWas(
  page: Page,
  { top }: OpenedBook,
): Promise<void> {
  const frames = distinct(await framesOfTheSeries(page));
  expect(
    frames.filter(
      ({ isSeriesShown, bookTop }) =>
        !isSeriesShown ||
        bookTop === null ||
        Math.abs(bookTop - top) > SLACK_PX,
    ),
    `the book's row was left at ${String(top)}:\n${JSON.stringify(frames)}`,
  ).toEqual([]);
}

async function followLinkInApp(page: Page, path: string): Promise<void> {
  await main(page).evaluate((screen, href) => {
    const link = document.createElement("a");
    link.href = href;
    screen.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page).toHaveURL(path);
}

async function scrollToTheEnd(page: Page): Promise<void> {
  const last = main(page)
    .locator(`a[href='/read/${shelf.idOf(BOOK_COUNT - 1)}']`)
    .filter({ visible: true })
    .first();
  await expect
    .poll(async () => {
      await main(page).evaluate((scroller) => {
        scroller.scrollTo({ top: scroller.scrollHeight });
      });
      return last.isVisible();
    })
    .toBe(true);
}

test.describe(
  "coming back to a series from the reader",
  { tag: "@native" },
  () => {
    for (const { way, isOffered, goBack } of WAYS_BACK) {
      test(`shows it where it was from its first frame, with ${way}`, async ({
        page,
        platform,
        hasTouch,
      }) => {
        test.skip(!isOffered(platform, hasTouch), "not offered here");
        await openTheSeries(page);
        await scrollDownTo(page, SERIES_DOWN);
        const book = await openTheBookInView(page);

        await recordFrames(page, book);
        await goBack(page);

        await expect(page).toHaveURL(SERIES_PAGE);
        await expectEveryFrameWhereItWas(page, book);
      });
    }

    test("shows it where it was after reading on into the next book", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      const next = bookAfter(book.id);
      await pressControl(
        page.getByRole("link", { name: /^Next (book|chapter|volume)/ }),
      );
      await expect(page).toHaveURL(`/read/${next?.id ?? ""}`);
      await waitForTheBook(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, book);
    });

    test("shows it where it was once the book is read, going on with the next one", async ({
      page,
    }) => {
      shelf = shelfReadBut((index) => index >= BOOK_IN_THE_MIDDLE);
      await openTheSeries(page);
      const book = await openBookAt(page, BOOK_IN_THE_MIDDLE);
      await finishTheBook(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, book);
      await expect(rowOf(page, book)).toContainText(/Read/);
      await expect(continueCard(page).getByRole("link")).toHaveAttribute(
        "href",
        `/read/${shelf.idOf(BOOK_IN_THE_MIDDLE + 1)}`,
      );
      await expect(continueCard(page)).toContainText(
        shelf.titleOf(BOOK_IN_THE_MIDDLE + 1),
      );
    });

    test("holds the rows still as the last unread book's Continue goes", async ({
      page,
    }) => {
      shelf = shelfReadBut((index) => index === BOOK_IN_THE_MIDDLE);
      await openTheSeries(page);
      const book = await openBookAt(page, BOOK_IN_THE_MIDDLE);
      await finishTheBook(page);
      seriesReads.isHolding = true;

      await recordFrames(page, book);
      await page.goBack();
      await severalFramesDrawn(page);
      releaseEvery(seriesReads);

      await expect(continueCard(page)).not.toHaveAttribute("aria-busy");
      await expect(continueCard(page).getByRole("link")).toHaveCount(0);
      await expectEveryFrameWhereItWas(page, book);
    });

    test("follows no Continue to a finished book while the series is read again", async ({
      page,
    }) => {
      await openTheSeries(page);
      await continueCard(page).getByRole("link").click();
      await expect(page).toHaveURL(`/read/${shelf.idOf(0)}`);
      await waitForTheBook(page);
      await finishTheBook(page);
      await page.keyboard.press("ArrowRight");
      await page
        .getByRole("link", { name: /^Read / })
        .filter({ visible: true })
        .click();
      await expect(page).toHaveURL(`/read/${shelf.idOf(1)}`);
      await waitForTheBook(page);
      seriesReads.isHolding = true;

      await page.goBack();
      await expect(continueCard(page)).toHaveAttribute("aria-busy", "true");
      const going = await boxOf(
        continueCard(page).getByRole("button", { disabled: true }),
      );
      await page.mouse.click(
        going.x + going.width / 2,
        going.y + going.height / 2,
      );
      await framesPassed(page);

      await expect(page).toHaveURL(SERIES_PAGE);
      await expect(continueCard(page).getByRole("link")).toHaveCount(0);
      releaseEvery(seriesReads);
      await expect(continueCard(page).getByRole("link")).toHaveAttribute(
        "href",
        `/read/${shelf.idOf(1)}`,
      );
    });

    test("follows no Continue to a finished book until that is saved", async ({
      page,
    }) => {
      saves.isHolding = true;
      await openTheSeries(page);
      await continueCard(page).getByRole("link").click();
      await expect(page).toHaveURL(`/read/${shelf.idOf(0)}`);
      await waitForTheBook(page);
      await finishTheBook(page);

      await page.goBack();
      await expect.poll(() => saves.waiting.length).toBe(1);
      await framesPassed(page);

      await expect(continueCard(page)).toHaveAttribute("aria-busy", "true");
      await expect(continueCard(page).getByRole("link")).toHaveCount(0);
      releaseEvery(saves);
      await expect(continueCard(page).getByRole("link")).toHaveAttribute(
        "href",
        `/read/${shelf.idOf(1)}`,
      );
    });

    test("says at once how far the book was read, however long the list", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollToTheEnd(page);
      const book = await openTheBookInView(page);
      await finishTheBook(page);
      seriesReads.isHolding = true;

      await recordFrames(page, book);
      await page.goBack();

      await expect(rowOf(page, book)).toContainText(/Read/);
      expect(seriesReads.waiting.length).toBeGreaterThan(0);
      releaseEvery(seriesReads);
      await expectEveryFrameWhereItWas(page, book);
    });

    test("says Just read on the row left when Up next goes back", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android marks the book just read");
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      await finishTheBook(page);
      await turnToUpNext(page);

      await page
        .getByRole("link", { name: "Back to the series", exact: true })
        .click();

      await expect(rowOf(page, book)).toContainText("Just read");
      await expect(rowOf(page, book)).toBeInViewport();
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY);
    });

    for (const { opened, open } of [
      { opened: "its summary", open: "More" },
      { opened: "its details", open: "Details" },
    ]) {
      test(`shows it where it was with ${opened} opened`, async ({ page }) => {
        shelf = shelfOfBooks({ summary: LONG_SUMMARY });
        await openTheSeries(page);
        const opener = main(page).getByRole("button", {
          name: open,
          exact: true,
        });
        test.skip(
          open === "Details" && (await opener.count()) === 0,
          "a wide page always shows them",
        );
        await opener.click();
        await scrollDownTo(page, SERIES_DOWN);
        const book = await openTheBookInView(page);

        await recordFrames(page, book);
        await page.goBack();

        await expect(page).toHaveURL(SERIES_PAGE);
        await expectEveryFrameWhereItWas(page, book);
      });
    }

    test("shows the books it had found where they were", async ({
      page,
      platform,
    }) => {
      test.skip(
        platform === "android",
        "Android closes the search as the book opens",
      );
      await openTheSeries(page);
      const field = main(page).getByRole("searchbox");
      if (!(await field.isVisible())) {
        await main(page).getByRole("button", { name: "Find a book" }).click();
      }
      await field.fill("v2");
      await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, book);
      await expect(field).toHaveValue("v2");
    });

    test("keeps a book found by a search on the screen once Back has closed the search", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "only Android closes the search");
      await openTheSeries(page);
      const field = main(page).getByRole("searchbox");
      if (!(await field.isVisible())) {
        await main(page).getByRole("button", { name: "Find a book" }).click();
      }
      await field.fill(`v${String(BOOK_FAR_DOWN + 1)}`);
      const href = `/read/${shelf.idOf(BOOK_FAR_DOWN)}`;
      await expect(rowLink(page, href)).toBeVisible();
      await framesPassed(page);
      const book = await openFromItsRow(page, href);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, book);
      await expect(rowOf(page, book)).toBeInViewport();
      await expect(
        rowLink(page, `/read/${shelf.idOf(BOOK_FAR_DOWN - 1)}`),
      ).toBeAttached();
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY);
    });

    test("shows it where it was though reading changed the library", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      await emitFakeEvent(page, LIBRARY_CHANGED);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      seriesReads.isHolding = true;

      await recordFrames(page, book);
      await page.goBack();
      await severalFramesDrawn(page);
      releaseEvery(seriesReads);

      await expectEveryFrameWhereItWas(page, book);
    });

    test("draws nothing it kept of a series that has gone meanwhile", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      isSeriesGone = true;
      await emitFakeEvent(page, LIBRARY_CHANGED);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      seriesReads.isHolding = true;

      await recordFrames(page, book);
      await page.goBack();
      await severalFramesDrawn(page);

      expect(
        distinct(await framesNow(page)).filter(
          ({ isSeriesShown }) => isSeriesShown,
        ),
      ).toEqual([]);
      releaseEvery(seriesReads);
    });

    test("shows it where it was among books listed on later pages", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollToTheEnd(page);
      const book = await openTheBookInView(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, book);
    });

    test("shows it where it was while it takes long to read again", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      seriesReads.isHolding = true;

      await recordFrames(page, book);
      await page.goBack();
      await expect(
        page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
      ).toBeAttached();
      await framesPassed(page);
      releaseEvery(seriesReads);

      await expectEveryFrameWhereItWas(page, book);
    });

    test("shows it where it was when Back closed a book's sheet before", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's Back closes a sheet");
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      const title = shelf.titleOf(BOOK_ON_SCREEN);
      await page.getByRole("button", { name: `More for ${title}` }).click();
      const sheet = page.getByRole("dialog", { name: title });
      await expect(sheet).toBeVisible();
      await page.goBack();
      await expect(sheet).toHaveCount(0);
      const book = await openTheBookInView(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, book);
    });

    test("opens it at its top when it is opened afresh afterwards", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollDownTo(page, SERIES_DOWN);
      await openTheBookInView(page);
      await page.goBack();
      await expect(page).toHaveURL(SERIES_PAGE);
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY);

      await openSeriesFromTheLibrary(page);

      expect(await scrollTopOf(page)).toBe(0);
    });
  },
);

test.describe(
  "coming back to another screen from the reader",
  { tag: "@native" },
  () => {
    for (const { screen, path } of [
      { screen: "the Library", path: LIBRARY },
      { screen: "History", path: HISTORY },
    ]) {
      test(`shows ${screen} where it was`, async ({ page }) => {
        await page.goto(path);
        await expect(
          main(page)
            .getByRole("link", { name: /Sample Series/ })
            .nth(1),
        ).toBeVisible();
        const left = await scrollDownTo(page, SERIES_DOWN);
        await followLinkInApp(page, `/read/${shelf.idOf(0)}`);
        await waitForTheBook(page);

        await page.goBack();

        await expect(page).toHaveURL(path);
        await expect
          .poll(async () => Math.abs((await scrollTopOf(page)) - left))
          .toBeLessThanOrEqual(SLACK_PX);
      });
    }
  },
);
