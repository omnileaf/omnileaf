import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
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
import { holdScriptedAnimations } from "./held-animations.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  ANDROID_EFFECTS_MS,
  ANDROID_FAST_SPATIAL_MS,
  easingOf,
  finishHeldMotions,
  notePlayedMotions,
  playedMotions,
  REDUCED_FADE_MS,
} from "./played-motion.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  PAGE_COUNT,
  readerBook,
  servePages,
  waitForTheOpeningScreen,
  type WireOpening,
} from "./reader-book.ts";
import { turnToUpNext, upNext } from "./reader-up-next-turn.ts";
import { stopTheClock } from "./stopped-clock.ts";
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
const LAST_PAGE = {
  reading: { state: "started", page: PAGE_COUNT },
  startPage: PAGE_COUNT - 1,
} as const;
const SUMMARY = {
  readSeconds: 72 * 60,
  pageCount: PAGE_COUNT,
  secondsPerPage: 23,
};
const ALL_LOOKS = "omnileaf.readerSettings.all";
const SERIES_LOOK = `omnileaf.readerSettings.series.${SERIES_ID}`;
const BLACK = "oklch(0 0 0)";
const WHITE = "oklch(1 0 0)";
const PAGES_ARRIVE = "reader-pages-arrive";
const PICTURE_ARRIVES = "reader-picture-arrives";
const BARS_ARRIVE = "reader-bars-arrive";
const UP_NEXT_FADES = "up-next-fades";
const UP_NEXT_RISES = "up-next-rises";
const TICK_DRAWS = "up-next-tick-draws";
const STROKES_OF_A_TICK = 2;
const VEIL_LIFTS = "reader-veil-lifts";
const MOTIONS = [PAGES_ARRIVE, PICTURE_ARRIVES, BARS_ARRIVE] as const;
const SPATIAL_MS = 450;
const FAST_EFFECTS_MS = 150;
const TOP_BAR_AND_BOTTOM_BAR = 2;

const shelf = new FakeShelf([UNREAD, UNREAD]);
const backSwipes = new BackSwipes();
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
        bookmarkedPages: [],
      };
    },
    readingSummary: () => SUMMARY,
    watchBackSwipes: backSwipes.watch,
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
  backSwipes.forget();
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

test.describe("leaving a book on an Android phone", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "only a phone settles the screen in",
    );
    await notePlayedMotions(page, { held: true });
    await servePages(page);
  });

  const veil = (page: Page) => page.locator("[data-reader-veil]");

  async function leaveFromTheBook(page: Page): Promise<void> {
    await openFromItsSeries(page);
    await expectOpen(page);
    await page.goBack();
    await expect(page).toHaveURL(SERIES);
    await expectSeries(page);
  }

  /** What the screen come back to plays, which has no name of its own. */
  function settling(page: Page) {
    return page.getByRole("main").evaluate((main) =>
      main
        .getAnimations()
        .filter((animation) => animation.constructor === Animation)
        .map(({ effect }) => ({
          ms: Number(effect?.getComputedTiming().duration),
          frames:
            effect instanceof KeyframeEffect
              ? effect
                  .getKeyframes()
                  .map(({ translate, opacity }) => ({ translate, opacity }))
              : [],
        })),
    );
  }

  for (const { background, colour } of [
    { background: "black", colour: BLACK },
    { background: "white", colour: WHITE },
  ]) {
    test(`fades a ${background} reader away while the screen settles in`, async ({
      page,
    }) => {
      await keep(page, {
        [ALL_LOOKS]: JSON.stringify({ pageTurn: "normal", background }),
      });
      await holdScriptedAnimations(page);

      await leaveFromTheBook(page);

      await expect(veil(page)).toHaveCSS("background-color", colour);
      await expect(veil(page)).toBeEmpty();
      expect(await playedMotions(page, VEIL_LIFTS)).toEqual([
        {
          id: VEIL_LIFTS,
          ms: FAST_EFFECTS_MS,
          easing: await easingOf(page, "effects"),
          from: { opacity: "1" },
          to: { opacity: "0" },
        },
      ]);
      expect(await settling(page)).toEqual([
        {
          ms: SPATIAL_MS,
          frames: [
            { translate: "-30px", opacity: "0" },
            { translate: "0px", opacity: "1" },
          ],
        },
      ]);

      await finishHeldMotions(page, VEIL_LIFTS);
      await expect(veil(page)).toHaveCount(0);
    });
  }

  test("takes a tap at once while the reader still fades away", async ({
    page,
  }) => {
    await leaveFromTheBook(page);
    await expect(veil(page)).toBeAttached();

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click();

    await expect(page).toHaveURL("/settings");
    await expect(veil(page)).toHaveCount(0);
  });

  test("only fades the reader away under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    await leaveFromTheBook(page);

    const [lifting] = await playedMotions(page, VEIL_LIFTS);
    expect(lifting?.ms).toBe(REDUCED_FADE_MS);
    expect(await settling(page)).toEqual([]);
  });

  test("shows the screen at once with Navigation animations off", async ({
    page,
  }) => {
    await keep(page, { [ANIMATIONS_PREFERENCE_KEY]: "navigation" });

    await leaveFromTheBook(page);
    await framesPassed(page);

    expect(await playedMotions(page, VEIL_LIFTS)).toEqual([]);
    expect(await settling(page)).toEqual([]);
  });

  test("leaves a swipe back to the move it drew itself", async ({ page }) => {
    await openFromItsSeries(page);
    await expectOpen(page);
    await backSwipes.send(started(), moved(0.5));

    await page.goBack();
    await expect(page).toHaveURL(SERIES);
    await expectSeries(page);
    await framesPassed(page);

    expect(await playedMotions(page, VEIL_LIFTS)).toEqual([]);
  });
});

test.describe("the end of a book on an Android phone", () => {
  const soFar = (page: Page) => page.locator("[data-counted-so-far]");
  const tick = (page: Page) => page.locator("[data-finished-tick] path");
  const counts = async (page: Page, ids: readonly string[]) =>
    Promise.all(ids.map(async (id) => (await playedMotions(page, id)).length));

  test.beforeEach(({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "only a phone marks the end of a book",
    );
    opensAt = LAST_PAGE;
  });

  async function openAtTheEnd(page: Page, look: object): Promise<void> {
    await keep(page, { [ALL_LOOKS]: JSON.stringify(look) });
    await servePages(page);
    await page.goto(BOOK);
    await expect(shown(page, PAGE_COUNT)).toBeVisible();
  }

  test("rises in over the reader's ground where pages turn at once", async ({
    page,
  }) => {
    await notePlayedMotions(page);
    await openAtTheEnd(page, INSTANT_TURNS);

    await turnToUpNext(page);

    expect(await playedMotions(page, UP_NEXT_FADES)).toEqual([
      {
        id: UP_NEXT_FADES,
        ms: ANDROID_EFFECTS_MS,
        easing: await easingOf(page, "effects"),
        from: { opacity: "0" },
        to: { opacity: "1" },
      },
    ]);
    expect(await playedMotions(page, UP_NEXT_RISES)).toMatchObject([
      {
        ms: SPATIAL_MS,
        from: { translate: "0px 30px" },
        to: { translate: "0px" },
      },
    ]);
  });

  test("comes in with the page turn alone where pages slide", async ({
    page,
  }) => {
    await notePlayedMotions(page);
    await openAtTheEnd(page, { pageTurn: "normal" });

    await turnToUpNext(page);
    await expect(tick(page).first()).toHaveCSS("opacity", "1");

    expect(await counts(page, [UP_NEXT_FADES, UP_NEXT_RISES])).toEqual([0, 0]);
    expect(await counts(page, [TICK_DRAWS])).toEqual([STROKES_OF_A_TICK]);
  });

  test("counts the figures up once and reads them out whole all along", async ({
    page,
  }) => {
    await page.clock.install();
    await openAtTheEnd(page, INSTANT_TURNS);
    await stopTheClock(page);

    await page.keyboard.press("ArrowRight");
    await expect(upNext(page)).toBeVisible();

    await expect(soFar(page)).toHaveText(["1 min", "0", "0 s"]);
    const stats = page.getByRole("group", { name: /^Reading stats/ });
    await expect(
      stats.getByText(String(PAGE_COUNT), { exact: true }),
    ).toBeAttached();
    await page.clock.runFor(SPATIAL_MS + 100);
    await expect(soFar(page)).toHaveCount(0);

    await page.keyboard.press("ArrowLeft");
    await expect(shown(page, PAGE_COUNT)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(upNext(page)).toBeVisible();
    await expect(soFar(page)).toHaveCount(0);
  });

  test("starts the next book at once on another turn", async ({ page }) => {
    await notePlayedMotions(page, { held: true });
    await openAtTheEnd(page, INSTANT_TURNS);
    await page.keyboard.press("ArrowRight");
    await expect(upNext(page)).toBeVisible();

    await page.keyboard.press("ArrowRight");

    await expect(page).toHaveURL(NEXT);
  });

  test("only fades in under reduced motion, its figures whole", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await notePlayedMotions(page, { held: true });
    await openAtTheEnd(page, INSTANT_TURNS);

    await page.keyboard.press("ArrowRight");
    await expect(upNext(page)).toBeVisible();

    expect(await playedMotions(page, UP_NEXT_FADES)).toMatchObject([
      { ms: REDUCED_FADE_MS },
    ]);
    expect(await counts(page, [UP_NEXT_RISES, TICK_DRAWS])).toEqual([0, 0]);
    await expect(soFar(page)).toHaveCount(0);
    await expect(tick(page).first()).toHaveCSS("opacity", "1");
  });

  test("stays still with the reader's animations off", async ({ page }) => {
    await keep(page, { [ANIMATIONS_PREFERENCE_KEY]: "reader" });
    await notePlayedMotions(page);
    await openAtTheEnd(page, INSTANT_TURNS);

    await turnToUpNext(page);

    expect(
      await counts(page, [UP_NEXT_FADES, UP_NEXT_RISES, TICK_DRAWS]),
    ).toEqual([0, 0, 0]);
    await expect(soFar(page)).toHaveCount(0);
    await expect(tick(page).first()).toHaveCSS("opacity", "1");
  });
});

test.describe("the reader's bars and bookmark on an Android phone", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "only a phone's timings are looked at",
    );
    await servePages(page);
    await page.goto(BOOK);
    await expectOpen(page);
  });

  const restOf = (bar: Locator) =>
    bar.evaluate((element) => {
      const { transitionDuration, translate } = getComputedStyle(element);
      return { transitionDuration, translate };
    });

  test("slides each bar in from its full height and out quicker", async ({
    page,
  }) => {
    const bars = [
      { bar: page.locator("main header"), away: "0px -100%" },
      {
        bar: page.locator("main [data-reader-bottom-bar]"),
        away: "0px 100%",
      },
    ];
    for (const { bar } of bars) {
      expect(await restOf(bar)).toEqual({
        transitionDuration: `${String(ANDROID_EFFECTS_MS / 1000)}s`,
        translate: "none",
      });
    }

    await page.getByRole("button", { name: "Hide the controls" }).click();
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();

    for (const { bar, away } of bars) {
      await expect
        .poll(() => restOf(bar))
        .toEqual({
          transitionDuration: `${String(FAST_EFFECTS_MS / 1000)}s`,
          translate: away,
        });
    }
  });

  test("lets a bookmark grow into place with a small bounce", async ({
    page,
  }) => {
    await page.addStyleTag({
      content:
        "main header svg, main header span { animation-play-state: paused !important; }",
    });
    const bookmark = page.getByRole("button", { name: /bookmark/i }).first();

    await bookmark.click();

    await expect
      .poll(() =>
        bookmark.evaluate((button) =>
          button
            .getAnimations({ subtree: true })
            .filter(
              (animation) =>
                animation instanceof CSSAnimation &&
                animation.animationName === "bookmark-settle",
            )
            .map(({ effect }) => ({
              ms: Number(effect?.getComputedTiming().duration),
              from:
                effect instanceof KeyframeEffect
                  ? String(effect.getKeyframes()[0]?.scale)
                  : undefined,
            })),
        ),
      )
      .toEqual([{ ms: ANDROID_FAST_SPATIAL_MS, from: "0.7" }]);
  });
});

for (const platform of ["ios", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({ platform, backend: backendOn(platform) });

    test("opens and leaves a book the way it always has", async ({ page }) => {
      await notePlayedMotions(page);
      await servePages(page);
      await openFromItsSeries(page);

      await expectStill(page);
      await page.goBack();
      await expect(page).toHaveURL(SERIES);
      await expectSeries(page);
      await framesPassed(page);
      expect(await playedMotions(page, VEIL_LIFTS)).toEqual([]);
    });
  });
}
