import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { BackSwipes } from "./back-swipe.ts";
import { commandsAsked, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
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
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import {
  BOOKS_PER_PAGE,
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
} from "./series-shelf.ts";

const LIBRARY = "/";
const HISTORY = "/history";
const SERIES_PAGE = `/series/${SERIES_ID}`;
const UNREAD = { state: "notStarted" } as const;
const BOOK_COUNT = 2.5 * BOOKS_PER_PAGE;
const SERIES_DOWN = 700;
const SERIES_IN_LIBRARY = 80;
const BOOKS_IN_HISTORY = 40;
const BOOK_ON_SCREEN = 6;
const SLACK_PX = 2;
const PAST_HALFWAY = 0.7;

let shelf = shelfOfBooks();
const backSwipes = new BackSwipes();
let seriesReads: HeldReads = { isHolding: false, waiting: [] };

interface SeriesFrame {
  readonly isSeriesShown: boolean;
  readonly scrollTop: number;
  readonly isBookInView: boolean;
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
    way: "Escape",
    isOffered: (_, hasTouch) => !hasTouch,
    goBack: (page) => page.keyboard.press("Escape"),
  },
];

function shelfOfBooks(): FakeShelf {
  return new FakeShelf(Array.from({ length: BOOK_COUNT }, () => UNREAD));
}

function bookAfter(id: string) {
  const index = shelf.books.findIndex((book) => book.id === id) + 1;
  return { ...NEXT_BOOK, id: shelf.idOf(index), title: shelf.titleOf(index) };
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
  watchBackSwipes: backSwipes.watch,
} satisfies FakeBackend);

test.use({ backend: BACKEND });

test.beforeEach(async ({ page }) => {
  shelf = shelfOfBooks();
  backSwipes.forget();
  seriesReads = { isHolding: false, waiting: [] };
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

async function openTheBookInView(page: Page): Promise<string> {
  await expect
    .poll(() => bookInView(page), { message: "no book in view" })
    .toBeDefined();
  const href = (await bookInView(page)) ?? "";
  await booksIn(page)
    .and(page.locator(`[href='${href}']`))
    .first()
    .evaluate((link: HTMLElement) => {
      link.click();
    });
  await expect(page).toHaveURL(href);
  await waitForTheBook(page);
  return href;
}

async function tapReaderBack(page: Page): Promise<void> {
  await page
    .getByRole("link", { name: `Back to ${SERIES_TITLE}`, exact: true })
    .click();
}

/** Notes each frame that began with the series on the screen in a task after it, once it is laid out and drawn, since a series that came in between has had no frame yet. */
async function recordFrames(page: Page, book: string): Promise<void> {
  await page.evaluate(
    ([series, href, title]) => {
      const frames: SeriesFrame[] = [];
      window.__omnileafSeriesFrames = frames;
      const isSeriesShown = (): boolean =>
        location.pathname === series &&
        document.querySelector("main h1")?.textContent.trim() === title;
      const note = (): void => {
        const screen = document.querySelector("main");
        const shown = screen?.getBoundingClientRect();
        frames.push({
          isSeriesShown: isSeriesShown(),
          scrollTop: screen?.scrollTop ?? 0,
          isBookInView: [
            ...(screen?.querySelectorAll(`a[href='${href}']`) ?? []),
          ].some((link) => {
            const box = link.getBoundingClientRect();
            return (
              shown !== undefined &&
              box.height > 0 &&
              box.bottom > shown.top &&
              box.top < shown.bottom
            );
          }),
        });
      };
      const { port1: drawn, port2: drawing } = new MessageChannel();
      drawn.onmessage = note;
      const eachFrame = (): void => {
        if (isSeriesShown()) {
          drawing.postMessage(undefined);
        }
        requestAnimationFrame(eachFrame);
      };
      requestAnimationFrame(eachFrame);
    },
    [SERIES_PAGE, book, SERIES_TITLE] as const,
  );
}

async function framesOfTheSeries(page: Page): Promise<SeriesFrame[]> {
  const framesNow = (): Promise<SeriesFrame[]> =>
    page.evaluate(() => window.__omnileafSeriesFrames ?? []);
  await untilSettled(
    page,
    framesNow,
    (frame, first) =>
      frame.isSeriesShown && frame.scrollTop === first.scrollTop,
  );
  return framesNow();
}

function distinct(frames: readonly SeriesFrame[]): SeriesFrame[] {
  return frames.filter(
    (frame, index) =>
      JSON.stringify(frame) !== JSON.stringify(frames[index - 1]),
  );
}

async function expectEveryFrameWhereItWas(
  page: Page,
  left: number,
): Promise<void> {
  const frames = distinct(await framesOfTheSeries(page));
  expect(
    frames.filter(
      ({ isSeriesShown, scrollTop, isBookInView }) =>
        !isSeriesShown ||
        !isBookInView ||
        Math.abs(scrollTop - left) > SLACK_PX,
    ),
    `the series was left at ${String(left)}:\n${JSON.stringify(frames)}`,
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
        const left = await scrollDownTo(page, SERIES_DOWN);
        const book = await openTheBookInView(page);

        await recordFrames(page, book);
        await goBack(page);

        await expect(page).toHaveURL(SERIES_PAGE);
        await expectEveryFrameWhereItWas(page, left);
      });
    }

    test("shows it where it was after reading on into the next book", async ({
      page,
    }) => {
      await openTheSeries(page);
      const left = await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      const next = bookAfter(book.replace("/read/", ""));
      await page
        .getByRole("link", { name: /^Next (book|chapter|volume)/ })
        .click();
      await expect(page).toHaveURL(`/read/${next.id}`);
      await waitForTheBook(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, left);
    });

    test("shows it where it was once the book is read, and says so", async ({
      page,
    }) => {
      await openTheSeries(page);
      const left = await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      shelf.finishReading(book.replace("/read/", ""));

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, left);
      await expect(
        main(page)
          .locator("li, tr")
          .filter({ has: page.locator(`a[href='${book}']`) })
          .filter({ visible: true })
          .first(),
      ).toContainText(/Read/);
    });

    test("shows it where it was among books it had read on to", async ({
      page,
    }) => {
      await openTheSeries(page);
      await scrollToTheEnd(page);
      const left = await scrollTopOf(page);
      const book = await openTheBookInView(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, left);
    });

    test("shows it where it was while it takes long to read again", async ({
      page,
    }) => {
      await openTheSeries(page);
      const left = await scrollDownTo(page, SERIES_DOWN);
      const book = await openTheBookInView(page);
      seriesReads.isHolding = true;

      await recordFrames(page, book);
      await page.goBack();
      await expect(
        page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
      ).toBeAttached();
      await framesPassed(page);
      releaseEvery(seriesReads);

      await expectEveryFrameWhereItWas(page, left);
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
      const left = await scrollTopOf(page);
      const book = await openTheBookInView(page);

      await recordFrames(page, book);
      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
      await expectEveryFrameWhereItWas(page, left);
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
