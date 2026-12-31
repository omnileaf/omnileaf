import type { Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import {
  entry,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";
import { openLibrary, scrollTo, seriesList } from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(60);
const HISTORY: readonly WireEntry[] = Array.from({ length: 30 }, (_, index) =>
  entry(index + 1, "2026-10-07T22:05:00.000Z", {
    state: "page",
    page: 3,
    pageCount: 24,
  }),
);
const EFFECTS_MS = 233;
const FAST_SPATIAL_MS = 383;
const NEXT_AFTER_MS = 20;
const FADE_REDUCED_MS = 150;
const FAR_DOWN_PX = 1500;
const FAR_DOWN = 24;
const FIRST = 0;
const LAST_IN_VIEW_AT_LEAST = 4;

let systemMotions: FakeChannel<boolean> | undefined;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  readingHistory: () => ({ entries: [...HISTORY], next: null }),
  librarySearch: () => ({ series: foundByTitle(LIBRARY), next: null }),
  librarySearchCount: () => LIBRARY.length,
  librarySearchChapters: () => ({ hits: [], next: null, count: 0 }),
  watchSystemReducedMotion: (channel) => {
    systemMotions = channel;
    return null;
  },
};

test.use({ platform: "android", backend: BACKEND, watchesArrivals: true });

test.beforeEach(async ({ page }) => {
  systemMotions = undefined;
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "a phone's covers");
  await page.clock.setFixedTime(THURSDAY_EVENING);
});

interface Arrival {
  readonly at: number;
  readonly duration: number;
  readonly delay: number;
}

/** What of the page is arriving, by how far down and along it stands, held where it starts. */
function arrivals(page: Page): Promise<Arrival[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter(({ id }) => id === "covers-arrive")
      .map(({ effect }) => {
        const { target } = effect as KeyframeEffect;
        const { duration, delay } = effect?.getTiming() ?? {};
        return {
          at: target?.getBoundingClientRect().top ?? 0,
          duration: Number(duration),
          delay: Number(delay),
        };
      }),
  );
}

/** Holds whatever a page already open brings in from now on, where nothing can be set up before it loads. */
async function holdArrivals(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { animate } = Element.prototype as {
      animate: (
        this: Element,
        ...args: Parameters<Element["animate"]>
      ) => Animation;
    };
    Element.prototype.animate = function held(keyframes, options) {
      const animation = animate.call(this, keyframes, options);
      if (animation.id === "covers-arrive") {
        animation.pause();
      }
      return animation;
    };
  });
}

async function openHistory(page: Page): Promise<void> {
  await page.goto("/history");
  await expect(
    page.getByText(seriesTitle(1), { exact: true }).first(),
  ).toBeAttached();
}

async function openSearch(page: Page): Promise<void> {
  await page.goto("/search");
  await page
    .getByRole("searchbox", { name: "Search your library" })
    .fill("sample");
  await expect(
    page
      .getByRole("list", { name: "Series found" })
      .getByRole("listitem")
      .first(),
  ).toBeAttached();
}

const PAGES = [
  ["the Library", openLibrary],
  ["History", openHistory],
  ["Search", openSearch],
] as const;

test.describe("a page's covers on an Android phone", { tag: "@native" }, () => {
  for (const [name, open] of PAGES) {
    test(`arrive one after another as ${name} opens`, async ({ page }) => {
      await holdScriptedAnimations(page);
      await open(page);

      await expect
        .poll(async () => (await arrivals(page)).length)
        .toBeGreaterThan(LAST_IN_VIEW_AT_LEAST);
      const arriving = await arrivals(page);
      const { height } = viewportOf(page);
      expect(arriving.every(({ at }) => at < height + EFFECTS_MS)).toBe(true);
      for (const [index, { duration, delay }] of arriving.entries()) {
        expect(duration).toBe(EFFECTS_MS);
        expect(delay).toBeLessThanOrEqual(index * NEXT_AFTER_MS);
        expect(duration + delay).toBeLessThanOrEqual(FAST_SPATIAL_MS + 0.01);
      }
      expect(arriving[FIRST]?.delay).toBe(0);
    });
  }

  test("can be opened from the first frame", async ({ page }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await expect.poll(async () => (await arrivals(page)).length).not.toBe(0);

    await seriesList(page)
      .getByRole("listitem")
      .nth(LAST_IN_VIEW_AT_LEAST)
      .getByRole("link")
      .first()
      .tap();

    await expect(page).toHaveURL(/\/series\//u);
  });

  test("stay where they are on a scroll and on the way back", async ({
    page,
  }) => {
    await openLibrary(page);
    await settle(page.getByRole("main"));

    const farDown = seriesList(page)
      .getByRole("link", { name: LIBRARY[FAR_DOWN]?.title ?? "" })
      .first();
    await scrollTo(page, FAR_DOWN_PX);
    await farDown.scrollIntoViewIfNeeded();
    expect(await arrivals(page)).toEqual([]);

    await farDown.tap();
    await expect(page).toHaveURL(/\/series\//u);
    await holdArrivals(page);
    await page.goBack();
    await expect(farDown).toBeInViewport();
    expect(await arrivals(page)).toEqual([]);
  });

  test("only fade as one under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await holdScriptedAnimations(page);
    await openLibrary(page);

    await expect.poll(async () => (await arrivals(page)).length).toBe(1);
    expect((await arrivals(page))[FIRST]?.duration).toBe(FADE_REDUCED_MS);
  });

  test("are simply there with Navigation animations off", async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "navigation");
    }, ANIMATIONS_PREFERENCE_KEY);
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await expect(
      seriesList(page).getByRole("listitem").first(),
    ).toBeInViewport();

    expect(await arrivals(page)).toEqual([]);
  });

  test("are simply there once the phone removes animations", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect.poll(() => systemMotions).toBeDefined();
    await systemMotions?.send(true);
    await holdArrivals(page);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Library" })
      .tap();
    await expect(
      seriesList(page).getByRole("listitem").first(),
    ).toBeInViewport();

    expect(await arrivals(page)).toEqual([]);
  });

  test("fade in for longer on the first screenful than further down", async ({
    page,
  }) => {
    await openLibrary(page);
    await settle(page.getByRole("main"));

    const firstScreen = seriesList(page).locator("[data-first-screen]");
    expect(await firstScreen.count()).toBeGreaterThan(LAST_IN_VIEW_AT_LEAST);
    expect(await firstScreen.count()).toBeLessThan(LIBRARY.length / 2);
  });
});
