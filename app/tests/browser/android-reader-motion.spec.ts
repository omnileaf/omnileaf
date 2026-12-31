import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import {
  ANDROID_EFFECTS_MS,
  easingOf,
  notePlayedMotions,
  playedMotions,
  REDUCED_FADE_MS,
} from "./played-motion.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  readerBook,
  servePages,
  waitForTheOpeningScreen,
  type WireOpening,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SERIES = `/series/${SERIES_ID}`;
const BOOK = `/read/${BOOK_ID}`;
const NEXT = `/read/${NEXT_BOOK.id}`;
const SHOWN_PAGE = 14;
const UNREAD = { state: "notStarted" } as const;
const OPENING = {
  reading: { state: "started", page: SHOWN_PAGE },
  startPage: SHOWN_PAGE - 1,
} as const;
const ALL_LOOKS = "omnileaf.readerSettings.all";
const SERIES_LOOK = `omnileaf.readerSettings.series.${SERIES_ID}`;
const BLACK = "oklch(0 0 0)";
const WHITE = "oklch(1 0 0)";
const PAGES_ARRIVE = "reader-pages-arrive";
const PICTURE_ARRIVES = "reader-picture-arrives";
const BARS_ARRIVE = "reader-bars-arrive";
const MOTIONS = [PAGES_ARRIVE, PICTURE_ARRIVES, BARS_ARRIVE] as const;
const TOP_BAR_AND_BOTTOM_BAR = 2;

const shelf = new FakeShelf([UNREAD, UNREAD]);
let opening: Promise<unknown> = Promise.resolve();
let opensAt: WireOpening = OPENING;

function backendOn(platform: Platform): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo(platform),
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: async (id) => {
      await opening;
      return {
        ...readerBook(opensAt),
        id,
        series: SERIES_ID,
        seriesTitle: SERIES_TITLE,
      };
    },
  };
}

test.use({
  platform: "android",
  colorScheme: "light",
  backend: backendOn("android"),
});

test.beforeEach(async ({ page }) => {
  opening = Promise.resolve();
  opensAt = OPENING;
  await keep(page, {
    [ALL_LOOKS]: JSON.stringify({ pageTurn: "normal" }),
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
  });
});

async function keep(
  page: Page,
  stored: Readonly<Record<string, string>>,
): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, value);
    }
  }, stored);
}

function holdTheOpening(): () => void {
  const held = Promise.withResolvers<undefined>();
  opening = held.promise;
  return () => {
    held.resolve(undefined);
  };
}

async function expectSeries(page: Page): Promise<void> {
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

async function openFromItsSeries(page: Page): Promise<void> {
  await page.goto(SERIES);
  await expectSeries(page);
  await followInApp(page, BOOK);
}

function shown(page: Page, number = SHOWN_PAGE): Locator {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

async function expectOpen(page: Page): Promise<void> {
  await expect(shown(page)).toBeVisible();
}

async function expectStill(page: Page): Promise<void> {
  await expectOpen(page);
  await framesPassed(page);
  for (const motion of MOTIONS) {
    expect(await playedMotions(page, motion)).toEqual([]);
  }
}

test.describe("while a book opens", () => {
  for (const { name, stored, ground } of [
    { name: "black ground", stored: {}, ground: BLACK },
    {
      name: "white ground its series was given",
      stored: { [SERIES_LOOK]: JSON.stringify({ background: "white" }) },
      ground: WHITE,
    },
  ]) {
    test(`waits on the reader's ${name}`, async ({ page }) => {
      await keep(page, {
        ...stored,
        [`omnileaf.readerSettings.scope.${SERIES_ID}`]: "series",
      });
      holdTheOpening();

      await openFromItsSeries(page);
      await waitForTheOpeningScreen(page);

      const waiting = page.getByRole("main");
      await expect(waiting).toHaveCSS("background-color", ground);
      await expect(waiting).toHaveCSS("position", "fixed");
      const { width, height } = viewportOf(page);
      expect(await waiting.boundingBox()).toEqual({
        x: 0,
        y: 0,
        width,
        height,
      });
    });
  }

  test("names what it does only once the book is slow to open, and always to a screen reader", async ({
    page,
  }) => {
    holdTheOpening();
    await page.clock.install();
    await page.goto(SERIES);
    await expectSeries(page);
    await page.clock.pauseAt(Date.now() + 60_000);

    await followInApp(page, BOOK);
    const words = page.getByRole("heading", { name: "Opening this book" });
    await expect(words).toBeAttached();
    await expect(words).toHaveCSS("opacity", "0");

    await page.clock.runFor(1000);
    await expect(words).toHaveCSS("opacity", "1");
  });

  test("goes back at once", async ({ page }) => {
    holdTheOpening();
    await openFromItsSeries(page);
    await waitForTheOpeningScreen(page);

    await page.getByRole("main").locator("a, button").first().click();

    await expect(page).toHaveURL(SERIES);
  });
});

test.describe("once a book is open on an Android phone", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "only a phone fades its reader in",
    );
    await notePlayedMotions(page, { held: true });
  });

  test("fades the page and the bars in together", async ({ page }) => {
    await servePages(page);
    await openFromItsSeries(page);
    await expectOpen(page);

    const fade = {
      ms: ANDROID_EFFECTS_MS,
      easing: await easingOf(page, "effects"),
      from: { opacity: "0" },
      to: { opacity: "1" },
    };
    expect(await playedMotions(page, PAGES_ARRIVE)).toEqual([
      { id: PAGES_ARRIVE, ...fade },
    ]);
    expect(await playedMotions(page, BARS_ARRIVE)).toEqual(
      Array.from({ length: TOP_BAR_AND_BOTTOM_BAR }, () => ({
        id: BARS_ARRIVE,
        ...fade,
      })),
    );
    expect(await playedMotions(page, PICTURE_ARRIVES)).toEqual([]);
  });

  test("fades the next book in the same way, on the ground of the last", async ({
    page,
  }) => {
    await keep(page, {
      [ALL_LOOKS]: JSON.stringify({ pageTurn: "normal", background: "white" }),
    });
    await servePages(page);
    await openFromItsSeries(page);
    await expectOpen(page);
    const open = holdTheOpening();

    await followInApp(page, NEXT);
    await waitForTheOpeningScreen(page);
    await expect(page.getByRole("main")).toHaveCSS("background-color", WHITE);
    open();
    await expectOpen(page);

    expect(await playedMotions(page, PAGES_ARRIVE)).toHaveLength(2);
  });

  test("hides the bars at once on a tap while they still come in", async ({
    page,
  }) => {
    await servePages(page);
    await openFromItsSeries(page);
    await expectOpen(page);
    const comingIn = () =>
      page.evaluate(
        (id) =>
          document.getAnimations().filter((motion) => motion.id === id).length,
        BARS_ARRIVE,
      );
    expect(await comingIn()).toBe(TOP_BAR_AND_BOTTOM_BAR);

    await page.getByRole("button", { name: "Hide the controls" }).click();

    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
    expect(await comingIn()).toBe(0);
  });

  test("turns the page while it still comes in", async ({ page }) => {
    await servePages(page);
    await openFromItsSeries(page);
    await expectOpen(page);

    await page.keyboard.press("ArrowRight");

    await expect(shown(page, SHOWN_PAGE + 1)).toBeVisible();
  });

  test("fades only as long as reduced motion lets it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await servePages(page);
    await openFromItsSeries(page);
    await expectOpen(page);

    const [pages] = await playedMotions(page, PAGES_ARRIVE);
    expect(pages).toMatchObject({
      ms: REDUCED_FADE_MS,
      from: { opacity: "0" },
      to: { opacity: "1" },
    });
  });

  test("stays still with the reader's animations off", async ({ page }) => {
    await keep(page, {
      [ANIMATIONS_PREFERENCE_KEY]: "reader",
    });
    await servePages(page);
    await openFromItsSeries(page);

    await expectStill(page);
  });
});

test("fades the first page in over its empty page when it comes later", async ({
  page,
}) => {
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "only a phone fades its reader in",
  );
  await notePlayedMotions(page);
  const served = Promise.withResolvers<undefined>();
  await servePages(page, () => served.promise);
  await openFromItsSeries(page);
  await expect(page.locator("main [data-shown-page]")).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(
        (id) => document.getAnimations().some((motion) => motion.id === id),
        PAGES_ARRIVE,
      ),
    )
    .toBe(false);

  served.resolve(undefined);

  await expect
    .poll(async () => (await playedMotions(page, PICTURE_ARRIVES)).length)
    .toBeGreaterThan(0);
  const [picture] = await playedMotions(page, PICTURE_ARRIVES);
  expect(picture).toMatchObject({
    ms: ANDROID_EFFECTS_MS,
    from: { opacity: "0" },
    to: { opacity: "1" },
  });
});

for (const platform of ["ios", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({ platform, backend: backendOn(platform) });

    test("opens a book the way it always has", async ({ page }) => {
      await notePlayedMotions(page);
      await servePages(page);
      await openFromItsSeries(page);

      await expectStill(page);
    });
  });
}
