import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  hasPhoneForm,
  LONG_PRESS_TOUCH,
  MEDIUM_MIN_WIDTH,
  selectByLongPress,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { heldAnimations, holdScriptedAnimations } from "./held-animations.ts";
import {
  openLibrary,
  scrolledBy,
  scrollTo,
  seriesList,
} from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(60);
const CATEGORIES = [{ id: "manga", name: "Manga" }] as LibraryCategory[];
const FAST_SPATIAL_MS = 383;
const EFFECTS_MS = 233;
const FADE_REDUCED_MS = 150;
const SCROLLED_PX = 900;
const PAST_THE_END = 1_000_000;
const PICKED = 7;
const SAME_PLACE_PX = 1;

let systemMotions: FakeChannel<boolean> | undefined;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  libraryCategories: () => [...CATEGORIES],
  categorySeries: (_category, after, listing) =>
    pagedSeries(() => LIBRARY.slice(0, 4))(after, listing),
  categorySeriesCount: () => 4,
  watchSystemReducedMotion: (channel) => {
    systemMotions = channel;
    return null;
  },
};

test.use({ platform: "android", backend: BACKEND });

test.beforeEach(({ page }) => {
  systemMotions = undefined;
  test.skip(!hasPhoneForm(page, "android"), "a phone's picking");
});

interface Moving {
  readonly id: string;
  readonly duration: number;
}

/** Every move of the app's own that is under way, held where it starts. */
function moving(page: Page): Promise<Moving[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.constructor === Animation)
      .map(({ id, effect }) => ({
        id,
        duration: Number(effect?.getTiming().duration),
      })),
  );
}

function cover(page: Page, at: number): Locator {
  return seriesList(page).getByRole("listitem").nth(at);
}

function pickingBar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

function tabBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

/** Whether the main tabs stand in a rail beside the page, as on a tablet held upright. */
function hasRail(page: Page): boolean {
  return viewportOf(page).width >= MEDIUM_MIN_WIDTH;
}

function leavingBar(page: Page): Locator {
  return page.locator("[data-leaving-bar]");
}

function stopPicking(page: Page): Promise<void> {
  return page.getByRole("button", { name: "Cancel selecting" }).click();
}

async function finishMoves(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.constructor === Animation) {
        animation.finish();
      }
    }
  });
}

async function topOf(locator: Locator): Promise<number> {
  return (await boxOf(locator)).y;
}

test.describe("picking in the phone's form", { tag: "@native" }, () => {
  test("moves the covers from where they stood to under the count, as one box", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const stood = await topOf(cover(page, PICKED));

    await selectByLongPress(page, cover(page, PICKED));

    await expect(pickingBar(page)).toBeAttached();
    expect(await topOf(cover(page, PICKED))).toBeCloseTo(stood, 0);
    expect(await moving(page)).toEqual(
      expect.arrayContaining([
        { id: "covers-make-way", duration: FAST_SPATIAL_MS },
        { id: "count-fades-in", duration: EFFECTS_MS },
        { id: "bar-slides-in", duration: FAST_SPATIAL_MS },
      ]),
    );
    await finishMoves(page);
    const rests = await topOf(cover(page, PICKED));
    expect(rests).toBeLessThan(stood - SAME_PLACE_PX);
    await expect(
      seriesList(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(1);
  });

  test("moves the covers back down as picking ends, and brings the title back", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const stood = await topOf(cover(page, PICKED));
    await selectByLongPress(page, cover(page, PICKED));
    await expect(pickingBar(page)).toBeAttached();
    await finishMoves(page);
    const under = await topOf(cover(page, PICKED));

    await stopPicking(page);

    await expect(pickingBar(page)).toHaveCount(0);
    expect(await topOf(cover(page, PICKED))).toBeCloseTo(under, 0);
    const played = await moving(page);
    expect(played).toContainEqual({
      id: "heading-fades-in",
      duration: EFFECTS_MS,
    });
    await finishMoves(page);
    expect(await topOf(cover(page, PICKED))).toBeCloseTo(stood, 0);
  });

  test("slides the picking bar up as the tab bar slides away, and back", async ({
    page,
  }) => {
    test.skip(hasRail(page), "a rail stays beside the page");
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const { height: screen } = viewportOf(page);
    const tabs = await boxOf(tabBar(page));

    await selectByLongPress(page, cover(page, PICKED));
    await expect(pickingBar(page)).toBeAttached();

    expect(await topOf(pickingBar(page))).toBeCloseTo(screen, 0);
    expect(await boxOf(leavingBar(page))).toEqual(tabs);
    await expect(leavingBar(page).locator("[id]")).toHaveCount(0);
    await finishMoves(page);
    await expect(leavingBar(page)).toHaveCount(0);
    const picking = await boxOf(pickingBar(page));
    expect(picking.y + picking.height).toBeCloseTo(screen, 0);

    await stopPicking(page);
    await expect(pickingBar(page)).toHaveCount(0);

    expect(await topOf(tabBar(page))).toBeCloseTo(screen, 0);
    expect((await boxOf(leavingBar(page))).y).toBeCloseTo(picking.y, 0);
    await expect(leavingBar(page).locator("[id]")).toHaveCount(0);
    await finishMoves(page);
    await expect(leavingBar(page)).toHaveCount(0);
    expect(await boxOf(tabBar(page))).toEqual(tabs);
  });

  test("slides only the picking bar beside an upright tablet's rail", async ({
    page,
  }) => {
    test.skip(!hasRail(page), "a phone's tabs give up their place");
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const { height: screen } = viewportOf(page);
    const rail = await boxOf(tabBar(page));

    await selectByLongPress(page, cover(page, PICKED));
    await expect(pickingBar(page)).toBeAttached();

    expect(await topOf(pickingBar(page))).toBeCloseTo(screen, 0);
    expect(await boxOf(tabBar(page))).toEqual(rail);
    await expect(leavingBar(page)).toHaveCount(0);
    await finishMoves(page);
    const picking = await boxOf(pickingBar(page));

    await stopPicking(page);
    await expect(pickingBar(page)).toHaveCount(0);

    expect(await boxOf(tabBar(page))).toEqual(rail);
    const leaving = await boxOf(leavingBar(page));
    expect(leaving.x).toBeCloseTo(picking.x, 0);
    expect(leaving.y).toBeCloseTo(picking.y, 0);
    expect(leaving.width).toBeCloseTo(picking.width, 0);
    await finishMoves(page);
    await expect(leavingBar(page)).toHaveCount(0);
  });

  test("keeps the covers where they are when the title has scrolled away", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Android's WebView is Chromium");
    await openLibrary(page);
    await scrollTo(page, SCROLLED_PX);
    await expect.poll(() => scrolledBy(page)).toBe(SCROLLED_PX);
    const inView = seriesList(page)
      .getByRole("listitem")
      .filter({ hasText: LIBRARY[18]?.title ?? "" });
    const stood = await topOf(inView);

    await selectByLongPress(page, inView);
    await expect(pickingBar(page)).toBeVisible();

    await settle(page.getByRole("main"));
    expect(Math.abs((await topOf(inView)) - stood)).toBeLessThanOrEqual(
      SAME_PLACE_PX,
    );
  });

  test("keeps the page's end where it is while the picking bar slides in", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Android's WebView is Chromium");
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await scrollTo(page, PAST_THE_END);
    const last = seriesList(page)
      .getByRole("listitem")
      .filter({ hasText: LIBRARY.at(-1)?.title ?? "" });
    await expect(last).toBeVisible();
    await selectByLongPress(page, last);
    await expect(pickingBar(page)).toBeAttached();

    await scrollTo(page, PAST_THE_END);
    const reached = await scrolledBy(page);
    await finishMoves(page);
    await framesPassed(page);

    expect(await scrolledBy(page)).toBe(reached);
  });

  test("keeps the cover pressed as the only one picked while the covers move under the finger", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const link = cover(page, PICKED).getByRole("link").first();
    const box = await boxOf(link);
    const at = { clientX: box.x + 20, clientY: box.y + 20 };
    await page.clock.install();

    await link.dispatchEvent("pointerdown", { ...LONG_PRESS_TOUCH, ...at });
    await page.clock.runFor(1000);
    await expect(pickingBar(page)).toBeAttached();
    await finishMoves(page);
    for (const step of [1, 2, 3]) {
      await page.evaluate(
        ({ touch, x, y }) => {
          document.elementFromPoint(x, y)?.dispatchEvent(
            new PointerEvent("pointermove", {
              ...touch,
              bubbles: true,
              clientX: x,
              clientY: y,
            }),
          );
        },
        { touch: LONG_PRESS_TOUCH, x: at.clientX, y: at.clientY + step },
      );
    }

    await expect(cover(page, PICKED).getByRole("checkbox")).toBeChecked();
    await expect(
      seriesList(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(1);
  });

  test("ends picking from its button while everything is still moving", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await selectByLongPress(page, cover(page, PICKED));
    await expect(pickingBar(page)).toBeAttached();

    await stopPicking(page);

    await expect(pickingBar(page)).toHaveCount(0);
    await expect(tabBar(page)).toBeAttached();
    await expect(leavingBar(page)).toHaveCount(1);
  });

  test("only fades the bars under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await holdScriptedAnimations(page);
    await openLibrary(page);

    await selectByLongPress(page, cover(page, PICKED));

    await expect(pickingBar(page)).toBeAttached();
    expect(await moving(page)).toEqual(
      expect.arrayContaining([
        { id: "count-fades-in", duration: FADE_REDUCED_MS },
        { id: "bar-fades-in", duration: FADE_REDUCED_MS },
        { id: "panel-fades-in", duration: FADE_REDUCED_MS },
      ]),
    );
    expect(await moving(page)).toHaveLength(3);
    await expect(leavingBar(page)).toHaveCount(0);
  });

  for (const still of ["Navigation off", "Remove animations"] as const) {
    test(`changes at once with ${still}`, async ({ page }) => {
      if (still === "Navigation off") {
        await page.addInitScript((key) => {
          localStorage.setItem(key, "navigation");
        }, ANIMATIONS_PREFERENCE_KEY);
      }
      await holdScriptedAnimations(page);
      await openLibrary(page);
      if (still === "Remove animations") {
        await expect.poll(() => systemMotions).toBeDefined();
        await systemMotions?.send(true);
      }

      await selectByLongPress(page, cover(page, PICKED));
      await expect(pickingBar(page)).toBeVisible();
      await stopPicking(page);
      await expect(tabBar(page)).toBeVisible();

      expect(await heldAnimations(page)).toEqual([]);
      await expect(leavingBar(page)).toHaveCount(0);
    });
  }
});
