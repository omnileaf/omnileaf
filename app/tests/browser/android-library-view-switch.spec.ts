import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  TABLET_ON_ITS_SIDE,
  test,
} from "./fixtures.ts";
import {
  ANDROID_EFFECTS_MS,
  easingOf,
  forgetPlayedMotions,
  notePlayedMotions,
  playedMotions,
  REDUCED_FADE_MS,
} from "./played-motion.ts";
import { sampleSeries } from "./series-catalog.ts";
import { choose, openViewOptions } from "./view-options.ts";

const VIEW_FADE = "library-view-fade";
const COUNT = 8;
const BEFORE = [{ opacity: "0" }, { opacity: "1" }] as const;

let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: sampleSeries(COUNT), next: null }),
    librarySeriesCount: () => COUNT,
    libraryView: () => storedView,
    setLibraryView: (view) => {
      storedView = view;
      return null;
    },
  } satisfies FakeBackend,
});

function tile(page: Page, index: number): Locator {
  return card(page, index).locator("[data-series-id]");
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(tile(page, 0)).toBeVisible();
}

async function holdStill(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    localStorage.setItem(key, "navigation");
  }, ANIMATIONS_PREFERENCE_KEY);
}

function card(page: Page, index: number): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .filter({ hasText: sampleSeries(COUNT)[index]?.title ?? "" });
}

test.describe(
  "the Library switched between covers and a list on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android phones' motion");
      storedView = DEFAULT_LIBRARY_VIEW;
    });

    test("fades the covers in once as a list, on the effects spring", async ({
      page,
    }) => {
      await notePlayedMotions(page);
      await openLibrary(page);
      await choose(await openViewOptions(page), "List");
      await expect
        .poll(() => playedMotions(page, VIEW_FADE))
        .toEqual([
          {
            id: VIEW_FADE,
            ms: ANDROID_EFFECTS_MS,
            easing: await easingOf(page, "effects"),
            from: BEFORE[0],
            to: BEFORE[1],
          },
        ]);

      await forgetPlayedMotions(page);
      await page.getByRole("radio", { name: "Grid" }).check({ force: true });
      await expect.poll(() => playedMotions(page, VIEW_FADE)).toHaveLength(1);
    });

    test("fades the list in over the short reduced fade", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await notePlayedMotions(page);
      await openLibrary(page);
      await choose(await openViewOptions(page), "List");
      await expect
        .poll(() => playedMotions(page, VIEW_FADE))
        .toEqual([
          expect.objectContaining({ ms: REDUCED_FADE_MS, easing: "ease-out" }),
        ]);
    });

    test("shows the list at once with Navigation off", async ({ page }) => {
      await holdStill(page);
      await notePlayedMotions(page);
      await openLibrary(page);
      await choose(await openViewOptions(page), "List");
      await expect.poll(() => storedView.display).toBe("list");
      await framesPassed(page);
      expect(await playedMotions(page, VIEW_FADE)).toEqual([]);
    });

    test("shows the list at once on a tablet on its side", async ({ page }) => {
      await page.setViewportSize(TABLET_ON_ITS_SIDE);
      await notePlayedMotions(page);
      await openLibrary(page);
      await choose(await openViewOptions(page), "List");
      await expect.poll(() => storedView.display).toBe("list");
      await framesPassed(page);
      expect(await playedMotions(page, VIEW_FADE)).toEqual([]);
    });
  },
);
