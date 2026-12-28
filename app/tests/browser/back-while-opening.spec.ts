import type { Locator, Page } from "@playwright/test";

import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  framesPassed,
  onPlatform,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { bookTitle, entry, seriesTitle } from "./history-entries.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { AT_ONCE, clickThenBack, pressBack } from "./shell-backs.ts";

const LIBRARY = [
  ...sampleSeries(1).map((series) => ({
    ...series,
    id: SERIES_ID,
    title: SERIES_TITLE,
  })),
  ...sampleSeries(40, 2),
];
const FAR_DOWN = "Sample Series 0030";
const CATEGORIES = [
  { id: "manga", name: "Manga" },
  { id: "comics", name: "Comics" },
] as const;
const LIBRARY_URL = /\/$/;
const HISTORY_URL = /\/history$/;
const SETTINGS_URL = /\/settings$/;
/** From the task of the tap to well after the page tapped has opened. */
const MOMENTS = [AT_ONCE, 0, 16, 30, 60, 200] as const;

let shelf = new FakeShelf([{ state: "notStarted" }]);
let aboutLoads = Promise.withResolvers<undefined>();
let isAboutAsked = false;
let overviewReads: Promise<undefined> | undefined;
/** What the page last told Android, which closes the app without asking the page while there is nothing to go back to. */
let toldAndroid: boolean[] = [];
const backSwipes = new BackSwipes();

test.beforeEach(() => {
  shelf = new FakeShelf([{ state: "notStarted" }]);
  aboutLoads = Promise.withResolvers<undefined>();
  isAboutAsked = false;
  overviewReads = undefined;
  toldAndroid = [];
  backSwipes.forget();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: onPlatform("android").backend.appInfo,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    libraryCategories: () => [...CATEGORIES],
    categorySeriesCount: () => LIBRARY.length,
    categorySeries: () => ({ series: LIBRARY, next: null }),
    seriesOverview: async (id) => {
      await overviewReads;
      return shelf.backend().seriesOverview(id);
    },
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    readingHistory: () => ({
      entries: [entry(4, "2026-10-08T21:40:00.000Z", { state: "end" })],
      next: null,
    }),
    whatsNew: async () => {
      isAboutAsked = true;
      await aboutLoads.promise;
      return DEFAULT_BACKEND.whatsNew();
    },
    followBackHistory: (canGoBack) => {
      toldAndroid.push(canGoBack);
      return null;
    },
    watchBackSwipes: backSwipes.watch,
  },
});

function aSeries(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(SERIES_TITLE) })
    .first();
}

function tab(page: Page, name: string): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name });
}

function settingsRow(page: Page, name: string): Locator {
  return page.getByRole("main").getByRole("link", { name });
}

interface Answers {
  readonly takesBack: boolean | undefined;
  readonly hasHeardTap: boolean | undefined;
}

/** Asks as early as Android can, whose question is a task of its own and never comes in the middle of a tap's. */
function answersInTheTaskAfter(tapped: Locator): Promise<Answers> {
  return tapped.evaluate(
    (element) =>
      new Promise<Answers>((resolve) => {
        const tappedAt = Date.now();
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          resolve({
            takesBack: window.__omnileafTakesBack?.(),
            hasHeardTap: window.__omnileafHasHeardTouch?.(tappedAt),
          });
        };
        port2.postMessage(undefined);
        (element as HTMLElement).click();
      }),
  );
}

async function expectPage(page: Page, name: string, url: RegExp) {
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(aSeries(page)).toBeVisible();
}

function skipBesideTheList(page: Page): void {
  test.skip(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH,
    "a wide window opens the first section beside the list",
  );
}

async function openSettings(page: Page): Promise<void> {
  skipBesideTheList(page);
  await openLibrary(page);
  await tab(page, "Settings").click();
  await expectPage(page, "Settings", SETTINGS_URL);
}

test.describe("Back while a page is opening", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform === "ios", "an iPhone swipes back instead");
  });

  for (const after of MOMENTS) {
    const moment = typeof after === "number" ? `${String(after)} ms` : after;

    test(`ends on the Library a series was tapped on (${moment}), and leaves the app with the next Back`, async ({
      page,
    }) => {
      await openLibrary(page);

      const stayed = await clickThenBack(aSeries(page), { after });

      expect(stayed).toEqual([true]);
      await expectPage(page, "Library", LIBRARY_URL);
      await expect(aSeries(page)).toBeVisible();
      await expect.poll(() => toldAndroid.at(-1)).toBe(false);
      expect(await pressBack(page)).toEqual([false]);
    });

    test(`ends on the Library a sheet opened a page from (${moment})`, async ({
      page,
    }) => {
      await openLibrary(page);
      const opener = page.getByRole("button", { name: "Every category" });
      test.skip((await opener.count()) === 0, "only a phone has the sheet");
      await opener.click();
      const sheet = page.getByRole("dialog", { name: "Categories" });
      await expect(sheet).toBeVisible();
      await settle(sheet);

      const stayed = await clickThenBack(
        sheet.getByRole("button", { name: "Edit", exact: true }),
        { after },
      );

      expect(stayed).toEqual([true]);
      await expectPage(page, "Library", LIBRARY_URL);
      await expect(sheet).toBeHidden();
      await expect.poll(() => toldAndroid.at(-1)).toBe(false);
      expect(await pressBack(page)).toEqual([false]);
    });

    test(`ends on the History a menu opened a series from (${moment}), one Back from the Library`, async ({
      page,
    }) => {
      await openLibrary(page);
      await tab(page, "History").click();
      await page
        .getByRole("button", {
          name: `More for ${seriesTitle(4)}, ${bookTitle(4)}`,
        })
        .click();
      const item = page.getByRole("menuitem", { name: "Open the series" });
      await expect(item).toBeVisible();
      await framesPassed(page);

      const stayed = await clickThenBack(item, { after });

      expect(stayed).toEqual([true]);
      await expectPage(page, "History", HISTORY_URL);
      await expect(page.getByRole("menu")).toHaveCount(0);

      expect(await pressBack(page)).toEqual([true]);
      await expectPage(page, "Library", LIBRARY_URL);
    });
  }

  for (const after of [AT_ONCE, 16, 60] as const) {
    test(`keeps the reader's place far down the Library when Back calls off a series tapped there (${typeof after === "number" ? `${String(after)} ms` : after})`, async ({
      page,
    }) => {
      await openLibrary(page);
      const main = page.locator("main").last();
      const link = page.getByRole("link", { name: new RegExp(FAR_DOWN) });
      const placeNow = () => main.evaluate((element) => element.scrollTop);
      await expect(async () => {
        await main.evaluate((element) => {
          element.scrollTop += element.clientHeight / 2;
        });
        await framesPassed(page);
        await expect(link).toBeInViewport({ ratio: 1, timeout: 100 });
      }).toPass({ intervals: [0] });
      const place = await placeNow();
      expect(place).toBeGreaterThan(0);

      expect(await clickThenBack(link, { after })).toEqual([true]);

      await expect(page).toHaveURL(LIBRARY_URL);
      expect(await placeNow()).toBe(place);
      await expect(link).toBeInViewport();
    });
  }

  test("has Android ask the page about Back while the first page opened is loading, and not once it is called off", async ({
    page,
  }) => {
    skipBesideTheList(page);
    await page.goto("/settings");
    await expectPage(page, "Settings", SETTINGS_URL);
    await expect.poll(() => toldAndroid.at(-1)).toBe(false);
    await settingsRow(page, "About").click();
    await expect.poll(() => isAboutAsked).toBe(true);

    await expect.poll(() => toldAndroid.at(-1)).toBe(true);
    expect(await pressBack(page)).toEqual([true]);

    expect(toldAndroid.at(-1)).toBe(false);
    await expectPage(page, "Settings", SETTINGS_URL);
  });

  test("answers Android from the task after a tap on that it takes Back, and not once the page is called off", async ({
    page,
  }) => {
    skipBesideTheList(page);
    await page.goto("/settings");
    await expectPage(page, "Settings", SETTINGS_URL);
    const takesBack = () =>
      page.evaluate(() => window.__omnileafTakesBack?.() ?? null);
    expect(await takesBack()).toBe(false);

    const rightAfterTheTap = await answersInTheTaskAfter(
      settingsRow(page, "About"),
    );

    expect(rightAfterTheTap).toEqual({ takesBack: true, hasHeardTap: true });
    await expect.poll(() => isAboutAsked).toBe(true);
    expect(await takesBack()).toBe(true);
    expect(await pressBack(page)).toEqual([true]);
    expect(await takesBack()).toBe(false);
  });

  test("tells Android it has yet to hear of a touch until the touch is over", async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "only a touch can be overtaken by a question");
    await openLibrary(page);
    const hasHeardSince = (since: number) =>
      page.evaluate(
        (touchedAt) => window.__omnileafHasHeardTouch?.(touchedAt),
        since,
      );
    const touchedAt = await page.evaluate(() => Date.now() + 1);
    const before = await hasHeardSince(touchedAt + 1_000);

    await page.getByRole("heading", { level: 1, name: "Library" }).tap();

    await expect.poll(() => hasHeardSince(touchedAt)).toBe(true);
    expect(before).toBe(false);
  });

  test("calls off a page that is slow to load, which never opens by itself after that", async ({
    page,
  }) => {
    await openSettings(page);
    await settingsRow(page, "About").click();
    await expect.poll(() => isAboutAsked).toBe(true);

    expect(await pressBack(page)).toEqual([true]);
    await expectPage(page, "Settings", SETTINGS_URL);
    aboutLoads.resolve(undefined);

    expect(await pressBack(page)).toEqual([true]);
    await expectPage(page, "Library", LIBRARY_URL);
  });

  test("previews no page behind for a back swipe while a page is loading, which stays on its way when the swipe is cancelled", async ({
    page,
  }) => {
    await openSettings(page);
    const main = page.locator("main").last();
    const behind = page.locator("[data-previous-screen]");
    await backSwipes.send(started(), moved(0.5));
    await expect(behind).toHaveCount(1);
    await backSwipes.send({ kind: "cancelled" });
    await expect(behind).toHaveCount(0);
    await settingsRow(page, "About").click();
    await expect.poll(() => isAboutAsked).toBe(true);

    await backSwipes.send(started(), moved(0.5));
    await framesPassed(page);

    await expect(behind).toHaveCount(0);
    await expect(main).toHaveCSS("transform", "none");
    await backSwipes.send({ kind: "cancelled" });
    aboutLoads.resolve(undefined);
    await expectPage(page, "About", /\/settings\/about$/);
  });

  test("leaves the page a slow one was tapped on with a second quick Back", async ({
    page,
  }) => {
    await openSettings(page);
    await settingsRow(page, "About").click();
    await expect.poll(() => isAboutAsked).toBe(true);

    expect(await pressBack(page, 2)).toEqual([true, true]);

    await expectPage(page, "Library", LIBRARY_URL);
    aboutLoads.resolve(undefined);
    await framesPassed(page);
    await expectPage(page, "Library", LIBRARY_URL);
  });

  for (const next of ["About", "General"]) {
    test(`opens ${next} tapped after the Back that called off About`, async ({
      page,
    }) => {
      await openSettings(page);
      await settingsRow(page, "About").click();
      await expect.poll(() => isAboutAsked).toBe(true);

      const link = await settingsRow(page, next).elementHandle();
      await page.evaluate((tapped) => {
        window.__omnileafStepBack?.();
        (tapped as HTMLElement).click();
      }, link);
      aboutLoads.resolve(undefined);

      await expectPage(page, next, new RegExp(`/${next.toLowerCase()}$`));
      expect(await pressBack(page)).toEqual([true]);
      await expectPage(page, "Settings", SETTINGS_URL);
    });
  }

  test("closes a menu opened while a page is loading, and lets the page open", async ({
    page,
  }) => {
    await openLibrary(page);
    await tab(page, "Settings").click();
    await tab(page, "Library").click();
    await page.getByRole("button", { name: /^Sort and filter/ }).waitFor();
    overviewReads = new Promise(() => undefined);

    const opener = await page
      .getByRole("button", { name: /^Sort and filter/ })
      .elementHandle();
    const link = await aSeries(page).elementHandle();
    const stayed = await page.evaluate(
      async ([tapped, opens]) => {
        for (const control of [tapped, opens]) {
          (control as HTMLElement).click();
          for (let tick = 0; tick < 50; tick += 1) {
            await Promise.resolve();
          }
        }
        return window.__omnileafStepBack?.();
      },
      [link, opener],
    );

    expect(stayed).toBe(true);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
  });
});
