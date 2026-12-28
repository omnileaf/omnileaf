import type { Locator, Page } from "@playwright/test";

import { bar, scrollTopOf, startAutoScroll } from "./auto-scroll.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import type { FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import {
  AS_ANDROID_SERVES,
  NOT_STARTED,
  readerBook,
  READER_MORE,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { stopTheClock } from "./stopped-clock.ts";

const HALFWAY = 0.5;
const SMALLEST_SCALE = 0.85;
const CORNER_PX = 45;
const EDGE_MARGIN_PX = 8;
const COMMIT_MS = 450;
const BEFORE_THE_COMMIT_ENDS_MS = COMMIT_MS - 50;
const PAST_THE_COMMIT_MS = 100;
const SPRING_BACK_SETTLED_MS = 400;
const AUTO_SCROLL_GOES_ON_MS = 4000;
const SERIES_DOWN = 250;
const SCROLL_SLACK_PX = 2;
const READER_URL = /\/read\//;
const SERIES_PATH = `/series/${SERIES_ID}`;
const HISTORY_PATH = "/history";
const PHONE = { width: 412, height: 700 };
const PHONE_SIDEWAYS = { width: 844, height: 390 };
const LOOK_KEY = "omnileaf.readerSettings.all";
const DIRECTION_KEY = `omnileaf.readingDirection.${SERIES_ID}`;
const LIGHT_SCRIM = "rgba(0, 0, 0, 0.32)";
const PAGES_GROUND = {
  black: "oklch(0 0 0)",
  white: "oklch(1 0 0)",
} as const;
const UNREAD = { state: "notStarted" } as const;

const shelf = new FakeShelf(Array.from({ length: 24 }, () => UNREAD));
const backSwipes = new BackSwipes();
const written: string[] = [];
let isStrip = false;
let systemReducedMotions: FakeChannel<boolean> | undefined;

function writes(name: string): () => null {
  return () => {
    written.push(name);
    return null;
  };
}

test.use({
  platform: "android",
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: (id) => ({
      ...(isStrip ? tallStripBook() : readerBook(NOT_STARTED)),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
    readingRestored: writes("readingRestored"),
    pageShown: writes("pageShown"),
    turnedPastEnd: writes("turnedPastEnd"),
    closeBook: writes("closeBook"),
    markBooksUndoable: writes("markBooksUndoable"),
    watchBackSwipes: backSwipes.watch,
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

test.beforeEach(() => {
  backSwipes.forget();
  systemReducedMotions = undefined;
  written.length = 0;
  isStrip = false;
});

interface Placement {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

function readerScreen(page: Page): Locator {
  return page.getByRole("main").locator("xpath=..");
}

function behind(page: Page): Locator {
  return page.locator("[data-previous-screen]");
}

function leaving(page: Page): Locator {
  return page.locator("[data-leaving-screen]");
}

function navigationBar(page: Page): Locator {
  return page.locator("[data-app-navigation]");
}

function placementOf(screen: Locator): Promise<Placement> {
  return screen.evaluate((element) => {
    const { a, e, f } = new DOMMatrixReadOnly(
      getComputedStyle(element).transform,
    );
    return { scale: a, x: e, y: f };
  });
}

async function keepSettings(
  page: Page,
  look: object,
  direction = "leftToRight",
): Promise<void> {
  await page.addInitScript(
    ({ entries }) => {
      for (const [key, value] of entries) {
        localStorage.setItem(key, value);
      }
    },
    {
      entries: [
        [LOOK_KEY, JSON.stringify(look)],
        [DIRECTION_KEY, direction],
        [`omnileaf.stripFound.${SERIES_ID}`, "seen"],
        ["omnileaf.readerGuide.strip", "seen"],
      ] as const,
    },
  );
}

async function openSeriesScrolledDown(page: Page): Promise<number> {
  await page.clock.install();
  await servePages(page, undefined, AS_ANDROID_SERVES);
  await page.goto(SERIES_PATH);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  const main = page.getByRole("main");
  await expect
    .poll(() =>
      main.evaluate((element, top) => {
        element.scrollTo({ top });
        return element.scrollTop;
      }, SERIES_DOWN),
    )
    .toBeGreaterThanOrEqual(SERIES_DOWN - SCROLL_SLACK_PX);
  return main.evaluate((element) => element.scrollTop);
}

async function openBookFrom(page: Page): Promise<void> {
  await followInApp(page, `/read/${shelf.idOf(0)}`);
  await expect(page).toHaveURL(READER_URL);
  await waitForTheBook(page);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
}

/** Focuses the button first: the controls go a few seconds after the book opens, and focus brings and keeps them. */
async function openTheMenu(page: Page): Promise<void> {
  const more = page.getByRole("button", { name: READER_MORE });
  await more.focus();
  await more.click();
}

async function expectReaderAtRest(page: Page): Promise<void> {
  await expect(readerScreen(page)).toHaveCSS("transform", "none");
  await expect(readerScreen(page)).toHaveCSS("border-top-left-radius", "0px");
  await expect(behind(page)).toHaveCount(0);
  await expect(leaving(page)).toHaveCount(0);
}

const LAYOUTS = [
  { name: "single pages", look: {}, direction: "leftToRight", strip: false },
  {
    name: "two pages",
    look: { layout: "two" },
    direction: "leftToRight",
    strip: false,
  },
  { name: "a long strip", look: {}, direction: "longStrip", strip: true },
] as const;

for (const { name, look, direction, strip } of LAYOUTS) {
  test(`shrinks the reader showing ${name} under a back swipe, with the series behind it where it was left, and puts it back untouched when the swipe is cancelled @native`, async ({
    page,
  }) => {
    isStrip = strip;
    await keepSettings(page, look, direction);
    const leftAt = await openSeriesScrolledDown(page);
    await openBookFrom(page);
    await expect.poll(() => written.length).toBeGreaterThan(0);
    await stopTheClock(page);
    const writtenBefore = [...written];
    const entriesBefore = await page.evaluate(() => history.length);
    const { width } = viewportOf(page);
    await backSwipes.send(started());

    await backSwipes.send(moved(1));

    const shift = (width - width * SMALLEST_SCALE) / 2 - EDGE_MARGIN_PX;
    await expect
      .poll(async () => (await placementOf(readerScreen(page))).x)
      .toBeCloseTo(shift);
    expect((await placementOf(readerScreen(page))).scale).toBeCloseTo(
      SMALLEST_SCALE,
    );
    await expect(readerScreen(page)).toHaveCSS(
      "border-top-left-radius",
      `${String(CORNER_PX)}px`,
    );
    await expect(behind(page).locator("h1").first()).toHaveText(SERIES_TITLE);
    await expect
      .poll(() =>
        behind(page)
          .locator("[data-screen-copy] > .contents > *")
          .evaluate((copy) => copy.scrollTop),
      )
      .toBe(leftAt);
    await expect(behind(page).locator("> div").last()).toHaveCSS(
      "background-color",
      LIGHT_SCRIM,
    );

    await backSwipes.send({ kind: "cancelled" });
    await page.clock.runFor(SPRING_BACK_SETTLED_MS);

    await expectReaderAtRest(page);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(READER_URL);
    expect(written).toEqual(writtenBefore);
    expect(await page.evaluate(() => history.length)).toBe(entriesBefore);
  });
}

test("lets the reader leave over the series once back goes through, with the navigation bar already in its place @native", async ({
  page,
}) => {
  await keepSettings(page, {});
  const leftAt = await openSeriesScrolledDown(page);
  const barAtFirst = await boxOf(navigationBar(page));
  await openBookFrom(page);
  await stopTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));
  expect(await boxOf(behind(page).locator("[data-app-navigation]"))).toEqual(
    barAtFirst,
  );
  const entering = await boxOf(behind(page).locator("[data-screen-copy]"));
  const readerLeft = await placementOf(readerScreen(page));

  await page.goBack();

  await expect(page).toHaveURL(SERIES_PATH);
  await expect(leaving(page)).toBeAttached();
  expect(await boxOf(navigationBar(page))).toEqual(barAtFirst);
  expect(await boxOf(page.getByRole("main"))).toEqual(entering);
  expect(await placementOf(leaving(page).locator("> div").last())).toEqual(
    readerLeft,
  );
  await expect(
    leaving(page).locator('img[alt="Page 1"]').first(),
  ).toHaveJSProperty("complete", true);
  await page.clock.runFor(BEFORE_THE_COMMIT_ENDS_MS);
  await expect(leaving(page)).toBeAttached();
  await page.clock.runFor(PAST_THE_COMMIT_MS);
  await expect(page.getByRole("main")).toHaveCSS("transform", "none");
  await expect(leaving(page)).toHaveCount(0);
  await expect(behind(page)).toHaveCount(0);
  await expect
    .poll(async () =>
      Math.abs(
        (await page.getByRole("main").evaluate((main) => main.scrollTop)) -
          leftAt,
      ),
    )
    .toBeLessThanOrEqual(SCROLL_SLACK_PX);
});

test("shows the strip where it was read to as it leaves", async ({ page }) => {
  isStrip = true;
  await keepSettings(page, {}, "longStrip");
  await openSeriesScrolledDown(page);
  await openBookFrom(page);
  await page.locator("[data-strip]").evaluate((strip) => {
    strip.scrollTop = 1500;
  });
  await expect.poll(() => scrollTopOf(page)).toBe(1500);
  await stopTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(HALFWAY));

  await page.goBack();

  await expect(page).toHaveURL(SERIES_PATH);
  await expect(leaving(page).locator("[data-strip]")).toHaveJSProperty(
    "scrollTop",
    1500,
  );
});

test("shows the page a book was opened from behind the reader, whichever it is", async ({
  page,
}) => {
  await keepSettings(page, {});
  await openSeriesScrolledDown(page);
  await followInApp(page, HISTORY_PATH);
  await expect(page).toHaveURL(HISTORY_PATH);
  const heading = page.getByRole("main").getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const title = (await heading.textContent()) ?? "";
  await openBookFrom(page);

  await backSwipes.send(started({ edge: "right" }));
  await backSwipes.send(moved(1, { edge: "right" }));

  const { width } = viewportOf(page);
  const shift = EDGE_MARGIN_PX - (width - width * SMALLEST_SCALE) / 2;
  await expect
    .poll(async () => (await placementOf(readerScreen(page))).x)
    .toBeCloseTo(shift);
  await expect(behind(page).locator("h1").first()).toHaveText(title.trim());
});

for (const [background, ground] of Object.entries(PAGES_GROUND)) {
  test(`keeps the reader's ${background} ground as it shrinks`, async ({
    page,
  }) => {
    await keepSettings(page, { background });
    await openSeriesScrolledDown(page);
    await openBookFrom(page);

    await backSwipes.send(started());
    await backSwipes.send(moved(HALFWAY));

    await expect(readerScreen(page)).not.toHaveCSS("transform", "none");
    await expect(page.getByRole("main")).toHaveCSS("background-color", ground);
  });
}

test("neither shrinks nor moves the reader when reduced motion is on", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await keepSettings(page, {});
  await openSeriesScrolledDown(page);
  await openBookFrom(page);

  await backSwipes.send(started());
  await backSwipes.send(moved(1, { touchY: 0.9 }));

  await expect(readerScreen(page)).toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await expect(readerScreen(page)).toHaveCSS("border-top-left-radius", "0px");
});

test("takes the reader away at once after a back swipe when the phone removes animations", async ({
  page,
}) => {
  await keepSettings(page, {});
  await openSeriesScrolledDown(page);
  await openBookFrom(page);
  await expect.poll(() => systemReducedMotions).toBeDefined();
  await systemReducedMotions?.send(true);
  await stopTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));

  await page.goBack();

  await expect(page).toHaveURL(SERIES_PATH);
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1 }),
  ).toHaveText(SERIES_TITLE);
  await expect(leaving(page)).toHaveCount(0);
  await expect(behind(page)).toHaveCount(0);
});

test("goes on scrolling by itself, with its bar still up, after a cancelled swipe", async ({
  page,
}) => {
  isStrip = true;
  await keepSettings(page, {}, "longStrip");
  await openSeriesScrolledDown(page);
  await openBookFrom(page);
  await startAutoScroll(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(HALFWAY));
  await expect(readerScreen(page)).not.toHaveCSS("transform", "none");

  await backSwipes.send({ kind: "cancelled" });
  await page.clock.runFor(SPRING_BACK_SETTLED_MS);

  await expectReaderAtRest(page);
  await expect(bar(page)).toBeVisible();
  const before = await scrollTopOf(page);
  await page.clock.runFor(AUTO_SCROLL_GOES_ON_MS);
  expect(await scrollTopOf(page)).toBeGreaterThan(before);
});

test("keeps the reader still while a back swipe belongs to a menu open in it", async ({
  page,
}) => {
  await keepSettings(page, {});
  await openSeriesScrolledDown(page);
  await openBookFrom(page);
  await openTheMenu(page);
  const menu = page.getByRole("menu").or(page.getByRole("dialog")).first();
  await expect(menu).toBeVisible();

  await backSwipes.send(started());
  await backSwipes.send(moved(HALFWAY));

  await expectReaderAtRest(page);
  await backSwipes.send({ kind: "released", progress: 1, velocity: 0 });
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(READER_URL);
  await backSwipes.send(started());
  await backSwipes.send(moved(HALFWAY));
  await expect(behind(page).locator("h1").first()).toHaveText(SERIES_TITLE);
});

test("draws the series behind to fit a phone turned on its side since the book was opened", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
  await page.setViewportSize(PHONE);
  await keepSettings(page, {});
  await openSeriesScrolledDown(page);
  await openBookFrom(page);
  await page.setViewportSize(PHONE_SIDEWAYS);
  await stopTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));
  const entering = await boxOf(behind(page).locator("[data-screen-copy]"));

  await page.goBack();

  await expect(page).toHaveURL(SERIES_PATH);
  await expect(leaving(page)).toBeAttached();
  expect(await boxOf(page.getByRole("main"))).toEqual(entering);
});

test("follows a second swipe made as the reader leaves with the series' own size", async ({
  page,
}) => {
  await keepSettings(page, {});
  await page.clock.install();
  await page.goto(HISTORY_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await servePages(page);
  await followInApp(page, SERIES_PATH);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  const seriesArea = await boxOf(page.getByRole("main"));
  await openBookFrom(page);
  await stopTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));
  await page.goBack();
  await expect(leaving(page)).toBeAttached();

  await backSwipes.send(started());
  await backSwipes.send(moved(HALFWAY));

  await expect.poll(() => boxOf(behind(page))).toEqual(seriesArea);
  await expect(behind(page).locator("[data-app-navigation]")).toHaveCount(0);
});

test("comes back to a book from the page opened out of it, and leaves the reader at rest", async ({
  page,
}) => {
  await keepSettings(page, {});
  await openSeriesScrolledDown(page);
  await openBookFrom(page);
  await followInApp(page, HISTORY_PATH);
  await expect(page).toHaveURL(HISTORY_PATH);
  const heading = page.getByRole("main").getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const title = (await heading.textContent()) ?? "";
  await stopTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));

  await page.goBack();

  await expect(page).toHaveURL(READER_URL);
  await expect(leaving(page).locator("h1").first()).toHaveText(title.trim());
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await page.clock.runFor(COMMIT_MS + PAST_THE_COMMIT_MS);
  await expectReaderAtRest(page);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
});
