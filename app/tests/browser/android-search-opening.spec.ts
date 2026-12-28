import type { Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import {
  ANDROID_EFFECTS_MS,
  easingOf,
  finishHeldMotions,
  notePlayedMotions,
  playedMotions,
} from "./played-motion.ts";
import { sampleSeries } from "./series-catalog.ts";

const SEARCH_OPENING = "search-field-opening";
const LIBRARY = sampleSeries(3);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
  } satisfies FakeBackend,
});

/** Waits for the covers, since the search button is drawn afresh as the Library loads. */
async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem"),
  ).toHaveCount(LIBRARY.length);
}

function entry(page: Page) {
  return page.getByRole("link", { name: "Search the library" });
}

function field(page: Page) {
  return page.getByRole("searchbox", { name: "Search your library" });
}

function startOf(page: Page): Promise<number> {
  return field(page)
    .locator("xpath=..")
    .evaluate((group) => group.getBoundingClientRect().left);
}

test.describe("opening Search on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android phones' motion");
  });

  test("carries the search button into the focused field on the effects spring", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openLibrary(page);
    const button = await boxOf(entry(page));

    await entry(page).tap();
    await expect(field(page)).toBeFocused();

    expect(await playedMotions(page, SEARCH_OPENING)).toEqual([
      expect.objectContaining({
        ms: ANDROID_EFFECTS_MS,
        easing: await easingOf(page, "effects"),
      }),
    ]);
    expect(await startOf(page)).toBeCloseTo(button.x, 0);
    await expect(page.getByRole("main")).toHaveCSS("translate", "none");
    await expect(page.locator("[data-outgoing-screen]")).toHaveCount(0);
    await finishHeldMotions(page, SEARCH_OPENING);
    expect(await startOf(page)).toBeLessThan(button.x);
  });

  test("goes back to the Library with the focus on the search button", async ({
    page,
  }) => {
    await openLibrary(page);
    await entry(page).tap();
    await expect(field(page)).toBeFocused();
    await page.goBack();
    await expect(entry(page)).toBeFocused();
  });

  test("shows neither the button's name nor a focus ring to a finger that typed and went back", async ({
    page,
  }) => {
    await openLibrary(page);
    await entry(page).tap();
    await expect(field(page)).toBeFocused();
    await field(page).fill("sample");
    await page.keyboard.press("s");
    await page.goBack();
    await expect(entry(page)).toBeFocused();
    await framesPassed(page);

    expect(
      await entry(page).evaluate((link) => link.matches(":focus-visible")),
    ).toBe(false);
    await expect(page.locator("[data-tooltip-content]")).toHaveCount(0);
  });

  test("keeps the focus ring for someone who leaves with a keyboard", async ({
    page,
  }) => {
    await openLibrary(page);
    await entry(page).tap();
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("s");
    await page.keyboard.press("Escape");
    await expect(entry(page)).toBeFocused();
    expect(
      await entry(page).evaluate((link) => link.matches(":focus-visible")),
    ).toBe(true);
  });

  for (const [name, hold] of [
    [
      "under reduced motion",
      (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
    ],
    [
      "with Navigation off",
      (page: Page) =>
        page.addInitScript((key) => {
          localStorage.setItem(key, "navigation");
        }, ANIMATIONS_PREFERENCE_KEY),
    ],
  ] as const) {
    test(`opens the field where it rests ${name}`, async ({ page }) => {
      await hold(page);
      await notePlayedMotions(page);
      await openLibrary(page);
      await entry(page).tap();
      await expect(field(page)).toBeFocused();
      await framesPassed(page);
      expect(await playedMotions(page, SEARCH_OPENING)).toEqual([]);
    });
  }

  test("opens the field where it rests when Search is not opened from the Library", async ({
    page,
  }) => {
    await notePlayedMotions(page);
    await page.goto("/search");
    await expect(field(page)).toBeVisible();
    expect(await playedMotions(page, SEARCH_OPENING)).toEqual([]);
  });
});
