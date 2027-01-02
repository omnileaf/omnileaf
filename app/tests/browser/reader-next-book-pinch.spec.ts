import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  readerBook,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import { turnToUpNext, upNext } from "./reader-up-next-turn.ts";
import { twoFingersOn } from "./touch-finger.ts";

const CLOSE_GAP = 30;
const OPEN_GAP = 150;
const LARGER = 1.5;
const SLOW_SLIDE_MS = 100_000;
const LOCKED = /maximum-scale=1, user-scalable=no/;
const NEXT_BOOK_PAGE = new RegExp(`/read/${NEXT_BOOK.id}$`);
const SERIES_PAGE = new RegExp(`/series/${BOOK_SERIES_ID}$`);
const REAL_TOUCHES_ONLY =
  "real touches go through Chromium's DevTools protocol";

const booksOf = (
  book: () => ReturnType<typeof readerBook>,
): Partial<FakeBackend> => ({
  readyBook: () => true,
  openBook: (id) => ({ ...book(), id, next: NEXT_BOOK }),
});

const PAGED = {
  ...DEFAULT_BACKEND,
  ...booksOf(() => readerBook(NOT_STARTED)),
} satisfies FakeBackend;

async function openPagesOnTheLast(page: Page): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
    "omnileaf.readerSettings.all": JSON.stringify({
      layout: "one",
      pageTurn: "slide",
    }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await page.keyboard.press("End");
  await expect(pageNumbered(page, PAGE_COUNT)).toBeInViewport();
  await settle(page.getByRole("main"));
}

async function openPagesOnUpNext(page: Page): Promise<void> {
  await openPagesOnTheLast(page);
  await turnToUpNext(page);
}

function pageNumbered(page: Page, number: number): Locator {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

async function turnToNextBook(page: Page): Promise<void> {
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(NEXT_BOOK_PAGE);
  await expect(pageNumbered(page, 1)).toBeVisible();
}

async function expectSlidIn(page: Page): Promise<void> {
  await expect(upNext(page)).toHaveCount(0);
  await expect(pageNumbered(page, 1)).toBeInViewport({ ratio: 0.9 });
  await settle(page.getByRole("main"));
}

function scaleOf(page: Page): Promise<number | undefined> {
  return page.evaluate(() => window.visualViewport?.scale);
}

function viewportContent(page: Page): Promise<string | null> {
  return page.locator('meta[name="viewport"]').getAttribute("content");
}

/** Every setting the page's zoom is given from now on, as each has the whole page laid out again. */
async function noteZoomSettings(page: Page): Promise<() => Promise<string[]>> {
  const noted = await page
    .locator('meta[name="viewport"]')
    .evaluateHandle((meta: HTMLMetaElement) => {
      const settings: string[] = [];
      new MutationObserver((changes) => {
        settings.push(...changes.map(() => meta.content));
      }).observe(meta, { attributes: true });
      return settings;
    });
  return () => noted.evaluate((settings) => settings);
}

async function pinchMiddle(page: Page): Promise<void> {
  const middle = await page.evaluate(() => ({
    x: innerWidth / 2,
    y: innerHeight / 2,
  }));
  const fingers = await twoFingersOn(page, middle, CLOSE_GAP);
  await fingers.spreadTo(OPEN_GAP);
  await fingers.release();
}

test.describe("pinching on into the next book", { tag: "@native" }, () => {
  test.use({ backend: PAGED });

  test("leaves the page's zoom as it is from one book to the next, and gives it back once the reader is left", async ({
    page,
  }) => {
    await openPagesOnUpNext(page);
    const zoomSettings = await noteZoomSettings(page);

    await turnToNextBook(page);
    await expectSlidIn(page);

    expect(await zoomSettings()).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(SERIES_PAGE);
    await expect.poll(() => viewportContent(page)).toMatch(LOCKED);
    await expect(page.locator(":root[data-pinch-zoom]")).toHaveCount(0);
  });

  test.describe("with real touches", () => {
    test.skip(
      ({ browserName, hasTouch }) => browserName !== "chromium" || !hasTouch,
      REAL_TOUCHES_ONLY,
    );

    test("makes the next book's page larger under two fingers as soon as it has slid in", async ({
      page,
    }) => {
      await openPagesOnUpNext(page);
      await turnToNextBook(page);
      await expectSlidIn(page);
      const { width } = await boxOf(pageNumbered(page, 1));

      await pinchMiddle(page);

      await expect
        .poll(async () => (await boxOf(pageNumbered(page, 1))).width)
        .toBeGreaterThan(width * LARGER);
    });

    test("takes two fingers on the next book's page while it slides in", async ({
      page,
    }) => {
      await openPagesOnUpNext(page);
      const { width } = await boxOf(page.getByRole("main"));
      await page.addStyleTag({
        content: `:root, :root * { --native-duration-slide: ${String(SLOW_SLIDE_MS)}ms !important; --native-duration-fast-spatial: ${String(SLOW_SLIDE_MS)}ms !important; }`,
      });
      await turnToNextBook(page);

      await pinchMiddle(page);

      await expect(upNext(page)).toHaveCount(0);
      await expect
        .poll(async () => (await boxOf(pageNumbered(page, 1))).width)
        .toBeGreaterThan(width * LARGER);
      expect(await scaleOf(page)).toBe(1);
    });
  });
});

test.describe("a page an iPhone's browser pinches", () => {
  test.skip(
    ({ browserName, hasTouch }) => browserName !== "chromium" || !hasTouch,
    REAL_TOUCHES_ONLY,
  );
  test.use({ backend: { ...PAGED, appInfo: () => fakeAppInfo("ios") } });

  test("opens the next book at its own size when the last page was left pinched", async ({
    page,
  }) => {
    await openPagesOnTheLast(page);
    await pinchMiddle(page);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);
    await turnToUpNext(page);
    expect(await scaleOf(page)).toBeGreaterThan(LARGER);

    await turnToNextBook(page);

    await expect.poll(() => scaleOf(page)).toBe(1);
    await expectSlidIn(page);
    expect(await viewportContent(page)).not.toMatch(LOCKED);
  });
});

test.describe("a strip after a strip", { tag: "@native" }, () => {
  test.skip(
    ({ browserName, hasTouch }) => browserName !== "chromium" || !hasTouch,
    REAL_TOUCHES_ONLY,
  );
  test.use({
    reducedMotion: "reduce",
    backend: { ...DEFAULT_BACKEND, ...booksOf(() => tallStripBook()) },
  });

  test("can be pinched as soon as it is there", async ({ page }) => {
    await markStripSeen(page);
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(page.locator("[data-strip]")).toBeVisible();
    await page.locator("[data-strip]").evaluate((strip) => {
      strip.scrollTop = strip.scrollHeight;
    });
    await expect(pageNumbered(page, PAGE_COUNT)).toBeInViewport();
    await page.keyboard.press("ArrowDown");
    await expect(upNext(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(page).toHaveURL(NEXT_BOOK_PAGE);
    await expect(pageNumbered(page, 1)).toBeInViewport();
    await framesPassed(page);

    await pinchMiddle(page);

    expect(await scaleOf(page)).toBeGreaterThan(LARGER);
  });
});
