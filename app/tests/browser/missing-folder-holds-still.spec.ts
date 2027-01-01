import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";
import { FOLDERS_WAIT_MS } from "../../src/lib/library/folders-wait.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  test as base,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

declare global {
  interface Window {
    __coverTops?: number[];
  }
}

const HIDDEN = 2;
const EVERY_SERIES = sampleSeries(8);
const STILL_THERE = EVERY_SERIES.slice(HIDDEN);
const COMICS_GONE = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-000000000002",
    kind: "linked",
    name: "Comics",
    location: "/media/Comics",
    isAvailable: false,
  },
  problem: { kind: "missing" },
  hiddenSeries: HIDDEN,
  isShownAnyway: false,
} as MissingFolder;

const CLOCK_AHEAD_MS = 1000;
const A_LITTLE_MS = 100;

const state = {
  listed: EVERY_SERIES,
  missing: [] as MissingFolder[],
  timesListed: 0,
};
const hiddenCounts: HeldReads = { isHolding: false, waiting: [] };
const seriesCounts: HeldReads = { isHolding: false, waiting: [] };
const folderReads: HeldReads = { isHolding: false, waiting: [] };

const test = base.extend({
  backend: async ({ platform }, use) => {
    await use({
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo(platform ?? "linux"),
      librarySeries: pagedSeries(() => {
        state.timesListed += 1;
        return state.listed;
      }),
      librarySeriesCount: async () => {
        await answerOnceReleased(seriesCounts);
        return state.listed.length;
      },
      missingLibraryFolders: async () => {
        await answerOnceReleased(folderReads);
        return [...state.missing];
      },
      libraryHiddenSeriesCount: async () => {
        await answerOnceReleased(hiddenCounts);
        return state.missing.length === 0 ? 0 : HIDDEN;
      },
    });
  },
});

function takeComicsAway(): void {
  state.missing = [COMICS_GONE];
  state.listed = STILL_THERE;
}

function card(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: "Comics isn’t there" });
}

function coverOf(page: Page, title: string): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("link", { name: title });
}

/** Notes where the first cover is on every frame that shows one. */
async function watchTheFirstCover(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const tops: number[] = [];
    window.__coverTops = tops;
    const look = () => {
      const cover = document.querySelector("ul[aria-label='Series'] a");
      if (cover !== null) {
        tops.push(Math.round(cover.getBoundingClientRect().top));
      }
      requestAnimationFrame(look);
    };
    look();
  });
}

/** Opens the Library on a stopped clock and waits until it has every answer but the folders'. */
async function openWhileFoldersAreAsked(page: Page): Promise<void> {
  folderReads.isHolding = true;
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + CLOCK_AHEAD_MS);
  await page.goto("/");
  await expect
    .poll(async () => {
      const unanswered = await page.evaluate(
        () => window.__omnileafFakeCommands?.().unanswered,
      );
      return (
        folderReads.waiting.length > 0 &&
        state.timesListed > 0 &&
        unanswered === folderReads.waiting.length
      );
    })
    .toBe(true);
}

async function pressOn(page: Page, cover: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(cover);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
}

/** Lets a folder go away and waits until the page has every answer about it. */
async function hearThatComicsWent(page: Page): Promise<void> {
  takeComicsAway();
  const answers = page.waitForFunction(() => {
    const { asked, unanswered } = window.__omnileafFakeCommands?.() ?? {
      asked: 0,
      unanswered: 1,
    };
    return asked > 0 && unanswered === 0;
  });
  await emitFakeEvent(page, "library-changed");
  await answers;
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(done);
        });
      }),
  );
}

test.describe("a missing folder on a phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(
      platform !== "android" && platform !== "ios",
      "only phones show the notice above the covers",
    );
    state.listed = EVERY_SERIES;
    state.missing = [];
    releaseEvery(hiddenCounts);
    releaseEvery(seriesCounts);
    releaseEvery(folderReads);
    state.timesListed = 0;
  });

  test("keeps its covers where they came when the number of series comes after them", async ({
    page,
  }) => {
    seriesCounts.isHolding = true;
    await watchTheFirstCover(page);

    await page.goto("/");
    await expect(coverOf(page, EVERY_SERIES[0]?.title ?? "")).toBeVisible();
    releaseEvery(seriesCounts);
    await expect(page.locator("[data-slot=series-count]")).toContainText(
      `${String(EVERY_SERIES.length)} series`,
    );
    await framesPassed(page);

    const tops = await page.evaluate(() => window.__coverTops ?? []);
    expect(new Set(tops).size).toBe(1);
  });

  test("shows its notice with the first covers, which stay where they came", async ({
    page,
  }) => {
    takeComicsAway();
    hiddenCounts.isHolding = true;
    await watchTheFirstCover(page);

    await page.goto("/");
    await expect(coverOf(page, STILL_THERE[0]?.title ?? "")).toBeVisible();
    await expect(card(page)).toBeVisible();
    await framesPassed(page);
    releaseEvery(hiddenCounts);
    await expect(page.locator("[data-slot=series-count]")).toContainText(
      `${String(HIDDEN)} hidden`,
    );
    await framesPassed(page);

    const tops = await page.evaluate(() => window.__coverTops ?? []);
    expect(new Set(tops).size).toBe(1);
  });

  test("holds its covers for a folder that answers a little after them, so they stay where they came", async ({
    page,
  }) => {
    takeComicsAway();
    await watchTheFirstCover(page);

    await openWhileFoldersAreAsked(page);
    await page.clock.runFor(A_LITTLE_MS);
    releaseEvery(folderReads);
    await expect(card(page)).toBeVisible();
    await expect(coverOf(page, STILL_THERE[0]?.title ?? "")).toBeVisible();
    await page.clock.runFor(A_LITTLE_MS);

    const tops = await page.evaluate(() => window.__coverTops ?? []);
    expect(new Set(tops).size).toBe(1);
  });

  test("shows its covers without the notice when a folder takes too long to answer", async ({
    page,
  }) => {
    takeComicsAway();
    const cover = coverOf(page, STILL_THERE[0]?.title ?? "");
    const skeletons = page.locator("[data-slot=skeleton]");

    await openWhileFoldersAreAsked(page);
    await page.clock.runFor(FOLDERS_WAIT_MS - 1);
    const heldBack = [await cover.count(), await skeletons.count()];
    await page.clock.runFor(1);
    await expect(cover).toBeVisible();
    const shownWithTheCovers = await card(page).count();
    releaseEvery(folderReads);

    await expect(card(page)).toBeVisible();
    expect(heldBack).toEqual([0, 0]);
    expect(shownWithTheCovers).toBe(0);
  });

  test("leaves the covers under a finger until its tap has opened one", async ({
    page,
  }) => {
    const [pressed] = STILL_THERE.slice(1);
    if (pressed === undefined) {
      throw new Error("the library lists no cover to press");
    }
    await page.goto("/");
    const cover = coverOf(page, pressed.title);
    await expect(cover).toBeVisible();
    const place = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("link", { name: pressed.title }) });
    const before = await boxOf(place);

    await pressOn(page, cover);
    await hearThatComicsWent(page);
    const during = await boxOf(place);
    await page.mouse.up();

    expect(during).toEqual(before);
    await expect(page).toHaveURL(new RegExp(`/series/${pressed.id}$`));
  });

  test("shows its notice once a finger that opened nothing has lifted", async ({
    page,
  }) => {
    await page.goto("/");
    const heading = page.getByRole("heading", { level: 1, name: "Library" });
    await expect(coverOf(page, STILL_THERE[0]?.title ?? "")).toBeVisible();

    await pressOn(page, heading);
    await hearThatComicsWent(page);
    const shownUnderTheFinger = await card(page).count();
    await page.mouse.up();

    await expect(card(page)).toBeVisible();
    await expect(coverOf(page, EVERY_SERIES[0]?.title ?? "")).toHaveCount(0);
    expect(shownUnderTheFinger).toBe(0);
  });
});

test("a missing folder on a desktop holds no covers back", async ({
  page,
  platform,
}) => {
  test.skip(platform !== undefined, "phones show the notice above the covers");
  takeComicsAway();

  await openWhileFoldersAreAsked(page);

  await expect(coverOf(page, STILL_THERE[0]?.title ?? "")).toBeVisible();
});
