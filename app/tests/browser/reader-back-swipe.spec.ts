import type { Page } from "@playwright/test";

import type { BackSwipe, SwipeEdge } from "../../src/lib/ipc/bindings.ts";
import { BackSwipes } from "./back-swipe.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  PAGE_COUNT,
  pinchTo,
  pressControl,
  READER_MORE,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const READER_URL = /\/read\//;
const SERIES_URL = new RegExp(`/series/${SERIES_ID}$`);
const HALFWAY = 0.5;
const PAST_HALFWAY = 0.7;
const BEFORE_HALFWAY = 0.3;
const TABLET = { width: 820, height: 1180 };
const FLICK = 1;
const LIBRARY_URL = /\/$/;
const LATE_CALL_MS = 300;
const SHORT_VIEWPORT = { width: 390, height: 300 };
const PHONE_SIDEWAYS = { width: 844, height: 390 };
const SMALL_PHONE_SIDEWAYS = { width: 700, height: 390 };

const UNREAD = { state: "notStarted" } as const;
const shelf = new FakeShelf([UNREAD, UNREAD, UNREAD]);
const backSwipes = new BackSwipes();
const allowedEdges: (SwipeEdge | null)[] = [];
let whileSeriesLoads: (() => Promise<void>) | undefined;
let bookOpening: PromiseWithResolvers<undefined> | undefined;
let booksOpened = 0;

const BACKEND = {
  ...DEFAULT_BACKEND,
  seriesOverview: async (id) => {
    await whileSeriesLoads?.();
    return shelf.backend().seriesOverview(id);
  },
  seriesBooks: (id, listing, after) =>
    shelf.backend().seriesBooks(id, listing, after),
  openBook: async (id) => {
    booksOpened += 1;
    await bookOpening?.promise;
    return {
      ...readerBook(NOT_STARTED),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    };
  },
  watchBackSwipes: backSwipes.watch,
  allowBackSwipe: (edge) => {
    allowedEdges.push(edge);
    return null;
  },
} satisfies typeof DEFAULT_BACKEND;

test.use({ backend: BACKEND });

test.beforeEach(() => {
  backSwipes.forget();
  allowedEdges.length = 0;
  whileSeriesLoads = undefined;
  bookOpening = undefined;
});

test.afterEach(() => {
  bookOpening?.resolve(undefined);
});

function readerScreen(page: Page) {
  return page.getByRole("main");
}

async function swipe(...steps: readonly BackSwipe[]): Promise<void> {
  await expect.poll(() => backSwipes.watchers).toBe(1);
  await backSwipes.send(...steps);
}

async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(resolve);
      }),
  );
}

function previousScreen(page: Page) {
  return page.locator("[data-previous-screen] > div").first();
}

function dimming(page: Page) {
  return page.locator("[data-previous-screen] > div").last();
}

async function askForBookFromItsSeries(
  page: Page,
  direction: "ltr" | "rtl" = "ltr",
): Promise<void> {
  await servePages(page);
  await page.goto(`/series/${SERIES_ID}`);
  const firstBook = page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
    .first();
  await expect(firstBook).toBeVisible();
  await page.evaluate((dir) => {
    document.documentElement.dir = dir;
  }, direction);
  await firstBook.click();
  await expect(page).toHaveURL(READER_URL);
}

async function expectBookOpen(page: Page): Promise<void> {
  await waitForTheBook(page);
  await expect(readerScreen(page)).toBeVisible();
}

async function expectBookDrawn(page: Page): Promise<void> {
  await expectBookOpen(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await nextFrame(page);
  await nextFrame(page);
}

async function openBookFromItsSeries(
  page: Page,
  direction: "ltr" | "rtl" = "ltr",
): Promise<void> {
  await askForBookFromItsSeries(page, direction);
  await expectBookOpen(page);
}

async function askForBookThatOpensSlowly(
  page: Page,
): Promise<PromiseWithResolvers<undefined>> {
  const opening = Promise.withResolvers<undefined>();
  bookOpening = opening;
  await askForBookFromItsSeries(page);
  await expect(openingHeading(page)).toBeVisible();
  await expect.poll(() => allowedEdges.at(-1)).toBe("left");
  return opening;
}

function openingHeading(page: Page) {
  return page.getByRole("heading", { name: "Opening this book" });
}

test.describe("swiping back from the reader", { tag: "@native" }, () => {
  test("takes a swipe from the left edge on an iPhone", async ({
    page,
    platform,
  }) => {
    await openBookFromItsSeries(page);

    await expect
      .poll(() => allowedEdges.at(-1))
      .toBe(platform === "ios" ? "left" : undefined);
  });

  test("moves the book with the finger and brings the series in from a fifth behind", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));

    await swipe({ kind: "moved", progress: HALFWAY });

    await expect
      .poll(async () => (await boxOf(readerScreen(page))).x - start.x)
      .toBeCloseTo(start.width * HALFWAY, 0);
    await expect(previousScreen(page)).toContainText(SERIES_TITLE);
    expect((await boxOf(previousScreen(page))).x - start.x).toBeCloseTo(
      -start.width * 0.1,
      0,
    );
    await expect(dimming(page)).toHaveCSS("opacity", "0.125");
  });

  test("brings the series in behind a swipe that starts as soon as the book is asked for", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await servePages(page);
    await page.goto(`/series/${SERIES_ID}`);
    const firstBook = page
      .getByRole("main")
      .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
      .first();
    await expect(firstBook).toBeVisible();
    await firstBook.click();
    await expect(page).toHaveURL(READER_URL);

    await swipe({ kind: "moved", progress: HALFWAY });

    await expect(previousScreen(page)).toContainText(SERIES_TITLE);
  });

  test("goes back to the series with a swipe while the book is still opening", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await askForBookThatOpensSlowly(page);
    const start = await boxOf(openingHeading(page));

    await swipe({ kind: "moved", progress: PAST_HALFWAY });

    await expect(previousScreen(page)).toContainText(SERIES_TITLE);
    await expect
      .poll(async () => (await boxOf(openingHeading(page))).x)
      .toBeGreaterThan(start.x);

    await swipe({ kind: "released", progress: PAST_HALFWAY, velocity: 0 });

    await expect(page).toHaveURL(SERIES_URL);
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
  });

  test("keeps the series behind a swipe while the book finishes opening under the finger", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    const opening = await askForBookThatOpensSlowly(page);
    await swipe({ kind: "moved", progress: PAST_HALFWAY });
    await expect(previousScreen(page)).toContainText(SERIES_TITLE);

    opening.resolve(undefined);

    await expectBookOpen(page);
    await expect(previousScreen(page)).toContainText(SERIES_TITLE);
    expect((await boxOf(readerScreen(page))).x).toBeGreaterThan(0);
    await expectBookDrawn(page);

    await swipe({ kind: "released", progress: PAST_HALFWAY, velocity: 0 });

    await expect(page).toHaveURL(SERIES_URL);
  });

  test("brings in the search page the book was opened from, whatever it searched for", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await servePages(page);
    await page.goto("/search?q=sample");
    await expect(
      page.getByRole("heading", { level: 1, name: "Search" }),
    ).toBeAttached();
    await page.evaluate((href) => {
      const link = document.createElement("a");
      link.href = href;
      document.body.append(link);
      link.click();
      link.remove();
    }, `/read/${BOOK_ID}`);
    await expect(page).toHaveURL(READER_URL);

    await expect.poll(() => backSwipes.watchers).toBeGreaterThan(0);
    await backSwipes.send({ kind: "moved", progress: HALFWAY });

    await expect(previousScreen(page)).toContainText("Search");
  });

  test("lands on the series when let go past halfway", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);

    await swipe(
      { kind: "moved", progress: PAST_HALFWAY },
      { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
    );

    await expect(page).toHaveURL(SERIES_URL);
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
  });

  test("springs back into the book when let go before halfway", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));

    await swipe(
      { kind: "moved", progress: BEFORE_HALFWAY },
      { kind: "released", progress: BEFORE_HALFWAY, velocity: 0 },
    );

    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    await expect(page).toHaveURL(READER_URL);
    expect((await boxOf(readerScreen(page))).x).toBe(start.x);
  });

  test("leaves the series in place when motion is reduced", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));

    await swipe({ kind: "moved", progress: HALFWAY });

    await expect(previousScreen(page)).toContainText(SERIES_TITLE);
    expect((await boxOf(previousScreen(page))).x).toBe(start.x);
  });

  test("lets a zoomed page pan instead of going back", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    await expect.poll(() => allowedEdges.at(-1)).toBe("left");

    await page.keyboard.press("Meta+=");

    await expect.poll(() => allowedEdges.at(-1)).toBeNull();

    await page.keyboard.press("Meta+0");

    await expect.poll(() => allowedEdges.at(-1)).toBe("left");
  });

  test("restores the iPhone edge swipe on Up next after a wide original-size page", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await page.addInitScript(
      (look) => {
        localStorage.setItem("omnileaf.readerSettings.all", look);
      },
      JSON.stringify({ fit: "original", ...INSTANT_TURNS }),
    );
    await openBookFromItsSeries(page);
    await page.keyboard.press("End");
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect.poll(() => allowedEdges.at(-1)).toBeNull();

    await page.keyboard.press("ArrowRight");
    await expect(page.locator("[data-up-next]")).toBeVisible();

    await expect.poll(() => allowedEdges.at(-1)).toBe("left");
    await swipe(
      { kind: "moved", progress: PAST_HALFWAY },
      { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
    );
    await expect(page).toHaveURL(SERIES_URL);
  });

  test("shows the zoom badge exactly while a pinched page holds the swipe", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const badge = page.getByText(/ to fit$/);
    await expect.poll(() => allowedEdges.at(-1)).toBe("left");
    await expect(badge).toBeHidden();

    await pinchTo(page, 2);

    await expect.poll(() => allowedEdges.at(-1)).toBeNull();
    await expect(badge).toHaveText("200% · Double-tap to fit");

    await pinchTo(page, 1);

    await expect.poll(() => allowedEdges.at(-1)).toBe("left");
    await expect(badge).toBeHidden();
  });

  test("goes back from the series with a swipe once it lands there", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    await swipe(
      { kind: "moved", progress: PAST_HALFWAY },
      { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
    );
    await expect(page).toHaveURL(SERIES_URL);

    await expect.poll(() => allowedEdges.at(-1)).toBe("left");
  });

  test("lands on the series when flicked before halfway", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);

    await swipe(
      { kind: "moved", progress: BEFORE_HALFWAY },
      { kind: "released", progress: BEFORE_HALFWAY, velocity: FLICK },
    );

    await expect(page).toHaveURL(SERIES_URL);
  });

  test("springs back into the book when the swipe is cancelled", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));

    await swipe({ kind: "moved", progress: HALFWAY }, { kind: "cancelled" });

    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    await expect(page).toHaveURL(READER_URL);
    expect((await boxOf(readerScreen(page))).x).toBe(start.x);
  });

  test("takes the next swipe on the series back to the library", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    await swipe(
      { kind: "moved", progress: PAST_HALFWAY },
      { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
    );
    await expect(page).toHaveURL(SERIES_URL);
    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();

    await backSwipes.send({ kind: "moved", progress: PAST_HALFWAY });
    await backSwipes.send({
      kind: "released",
      progress: PAST_HALFWAY,
      velocity: 0,
    });

    await expect(page).toHaveURL(LIBRARY_URL);
  });

  test("lands on the series scrolled as it showed behind the swipe", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await page.setViewportSize(SHORT_VIEWPORT);
    await servePages(page);
    await page.goto(`/series/${SERIES_ID}`);
    const firstBook = page
      .getByRole("main")
      .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
      .first();
    await expect(firstBook).toBeAttached();
    await page.getByRole("main").evaluate((main) => {
      main.scrollTop = main.scrollHeight;
    });
    await firstBook.dispatchEvent("click");
    await expect(page).toHaveURL(READER_URL);

    await swipe({ kind: "moved", progress: PAST_HALFWAY });
    const shownWhileSwiping = await page
      .locator("[data-previous-screen] .contents > div")
      .first()
      .evaluate((copy) => copy.scrollTop);
    await expectBookDrawn(page);
    await swipe({ kind: "released", progress: PAST_HALFWAY, velocity: 0 });

    await expect(page).toHaveURL(SERIES_URL);
    expect(shownWhileSwiping).toBeGreaterThan(0);
    await expect
      .poll(() => page.getByRole("main").evaluate((main) => main.scrollTop))
      .toBe(shownWhileSwiping);
  });

  test("puts the book back when the swipe turns off part way", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));
    await swipe({ kind: "moved", progress: HALFWAY });
    await expect
      .poll(async () => (await boxOf(readerScreen(page))).x)
      .not.toBe(start.x);

    await page.setViewportSize(TABLET);

    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    await expect
      .poll(async () => (await boxOf(readerScreen(page))).x)
      .toBe(start.x);
  });

  test("lets the rest of a swipe go once the swipe turns off part way", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    await swipe({ kind: "moved", progress: HALFWAY });
    await page.setViewportSize(TABLET);
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    const start = await boxOf(readerScreen(page));

    await swipe(
      { kind: "moved", progress: PAST_HALFWAY },
      { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
    );
    await nextFrame(page);

    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    expect((await boxOf(readerScreen(page))).x).toBe(start.x);
    await expect(page).toHaveURL(READER_URL);
  });

  test("puts the book back when the way back to the series goes nowhere", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));
    whileSeriesLoads = async () => {
      whileSeriesLoads = undefined;
      const openedBefore = booksOpened;
      await page.evaluate(() => {
        const toThisBook = document.createElement("a");
        toThisBook.href = location.pathname;
        document.body.append(toThisBook);
        toThisBook.click();
        toThisBook.remove();
      });
      await expect.poll(() => booksOpened).toBeGreaterThan(openedBefore);
    };

    await swipe(
      { kind: "moved", progress: PAST_HALFWAY },
      { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
    );

    await expect(page).toHaveURL(READER_URL);
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    await expect
      .poll(async () => (await boxOf(readerScreen(page))).x)
      .toBe(start.x);
  });

  test("keeps More open as the phone turns, and lets the book move once it is closed", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    await pressControl(page.getByRole("button", { name: READER_MORE }));
    await expect(page.getByRole("menu")).toBeVisible();
    await page.setViewportSize(SMALL_PHONE_SIDEWAYS);
    await framesPassed(page);
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    const start = await boxOf(readerScreen(page));

    await swipe({ kind: "moved", progress: HALFWAY });

    await expect
      .poll(async () => (await boxOf(readerScreen(page))).x)
      .not.toBe(start.x);
  });

  test.describe("in a book read right to left", () => {
    test.use({
      backend: {
        ...BACKEND,
        openBook: async (id) => ({
          ...(await BACKEND.openBook(id)),
          readingDirection: "rightToLeft",
        }),
      },
    });

    test("leaves the left edge to the drag that turns to the next page", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await openBookFromItsSeries(page);
      await expect.poll(() => allowedEdges.at(-1)).toBeNull();
    });

    test("lets a swipe from the right edge go back in right-to-left layouts", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await openBookFromItsSeries(page, "rtl");

      await expect.poll(() => allowedEdges.at(-1)).toBe("right");
    });
  });

  test("leaves the right edge to the drag that turns to the next page in right-to-left layouts", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page, "rtl");
    await expect.poll(() => allowedEdges.at(-1)).toBeNull();
  });

  test("moves the book the other way once the layout turns right to left", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    await openBookFromItsSeries(page);
    const start = await boxOf(readerScreen(page));
    await swipe({ kind: "moved", progress: HALFWAY }, { kind: "cancelled" });
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });

    await swipe({ kind: "moved", progress: HALFWAY });

    await expect
      .poll(async () => (await boxOf(readerScreen(page))).x - start.x)
      .toBeCloseTo(-start.width * HALFWAY, 0);
  });

  for (const { panel, open } of [
    {
      panel: "Jump to a book",
      open: (page: Page) =>
        pressControl(
          page.getByRole("button", { name: /Jump to a book/ }).first(),
        ),
    },
    {
      panel: "Reading settings",
      open: (page: Page) =>
        pressControl(
          page.getByRole("button", { name: "Reading settings", exact: true }),
        ),
    },
    {
      panel: "More",
      open: (page: Page) =>
        pressControl(page.getByRole("button", { name: READER_MORE })),
    },
    {
      panel: "Light",
      open: (page: Page) =>
        pressControl(
          page.getByRole("button", { name: "Light", exact: true }).first(),
        ),
    },
    {
      panel: "reading direction",
      open: (page: Page) =>
        pressControl(
          page.getByRole("button", { name: /Left to right/ }).first(),
        ),
    },
    {
      panel: "Keyboard shortcuts",
      open: (page: Page) => page.keyboard.press("Shift+?"),
    },
  ]) {
    test(`closes ${panel} first instead of leaving the book`, async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await openBookFromItsSeries(page);
      await open(page);
      const opened = page.locator('[role="dialog"], [role="menu"]');
      await expect(opened).toBeVisible();

      await swipe(
        { kind: "moved", progress: PAST_HALFWAY },
        { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
      );

      await expect(opened).toHaveCount(0);
      await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
      await expect(page).toHaveURL(READER_URL);
    });

    test(`keeps the book still under ${panel} while the edge is dragged`, async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await openBookFromItsSeries(page);
      const start = await boxOf(page.locator("main").first());
      await open(page);
      await expect(
        page.locator('[role="dialog"], [role="menu"]'),
      ).toBeVisible();

      await swipe({ kind: "moved", progress: PAST_HALFWAY });
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            requestAnimationFrame(resolve);
          }),
      );

      expect((await boxOf(page.locator("main").first())).x).toBe(start.x);
      await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    });
  }

  test.describe("when the phone takes the calls out of order", () => {
    let inFlight = 0;

    test.use({
      backend: {
        ...BACKEND,
        allowBackSwipe: async (edge) => {
          inFlight += 1;
          if (edge === null) {
            await new Promise((resolve) => setTimeout(resolve, LATE_CALL_MS));
          }
          allowedEdges.push(edge);
          inFlight -= 1;
          return null;
        },
      },
    });

    test("keeps the swipe on for the book once the series lets it go", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await openBookFromItsSeries(page);

      await expect
        .poll(() => (inFlight === 0 ? allowedEdges.at(-1) : "sending"))
        .toBe("left");
    });
  });

  test.describe("on an iPhone held sideways", () => {
    test.use({ viewport: PHONE_SIDEWAYS });

    test("takes a swipe from the left edge", async ({ page, platform }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await openBookFromItsSeries(page);

      await expect.poll(() => allowedEdges.at(-1)).toBe("left");
    });
  });

  test.describe("on a tablet", () => {
    test.use({ viewport: TABLET });

    test("keeps the reader free of the edge swipe", async ({
      page,
      platform,
    }) => {
      await openBookFromItsSeries(page);

      await expect
        .poll(() => allowedEdges.at(-1))
        .toBe(platform === "ios" ? null : undefined);
    });
  });
});
