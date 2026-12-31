import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  hasPhoneForm,
  MEDIUM_MIN_WIDTH,
  TABLET_ON_ITS_SIDE,
  test,
  viewportOf,
} from "./fixtures.ts";
import { heldAnimations, holdScriptedAnimations } from "./held-animations.ts";
import {
  chosenTab,
  expectChosen,
  openLibrary,
  seriesList,
  tabs,
} from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { dispatchedFinger } from "./touch-finger.ts";

const LIBRARY = sampleSeries(12);
const CATEGORIES = [
  "Manga",
  "Comics",
  "Plan to read",
  "Favourites",
  "Seinen",
].map((name) => ({ id: name, name })) as LibraryCategory[];
const FAST_SPATIAL_MS = 383;
const EFFECTS_MS = 233;
const FADE_REDUCED_MS = 150;
const COMES_FROM = "30px";
const TAB_INLINE_PADDING = 16;
const LINE_PLACES = 0;
const SWIPED_PX = 60;
const SWIPE_STEPS = 6;
const UPRIGHT_TABLET = { width: 820, height: 1180 };

interface Played {
  readonly id: string;
  readonly duration: number;
  readonly frames: readonly Readonly<Record<string, string>>[];
}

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

test.beforeEach(async ({ page }) => {
  systemMotions = undefined;
  await holdScriptedAnimations(page);
});

function covers(page: Page): Locator {
  return page.locator("[data-pager]");
}

function played(moving: Locator): Promise<Played[]> {
  return moving.evaluate((element) =>
    element.getAnimations({ subtree: true }).flatMap((animation) => {
      const { effect } = animation;
      if (
        animation.constructor !== Animation ||
        !(effect instanceof KeyframeEffect) ||
        effect.target !== element
      ) {
        return [];
      }
      return [
        {
          id: animation.id,
          duration: Number(effect.getTiming().duration),
          frames: effect
            .getKeyframes()
            .map((frame) =>
              Object.fromEntries(
                ["translate", "scale", "opacity"].flatMap((property) =>
                  property in frame
                    ? [[property, String(frame[property])]]
                    : [],
                ),
              ),
            ),
        },
      ];
    }),
  );
}

function arrivesFrom(shift: string): Played[] {
  return [
    {
      id: "tab-fades-in",
      duration: EFFECTS_MS,
      frames: [{ opacity: "0" }, { opacity: "1" }],
    },
    {
      id: "tab-slides-in",
      duration: FAST_SPATIAL_MS,
      frames: [{ translate: shift }, { translate: "0px" }],
    },
  ];
}

/** Where the line under a tab is drawn now, whatever is moving it. */
function lineUnder(tab: Locator): Promise<{ left: number; right: number }> {
  return tab.evaluate((element) => {
    const { left } = element.getBoundingClientRect();
    const style = getComputedStyle(element, "::after");
    const width = Number.parseFloat(style.width);
    const moved = Number.parseFloat(style.translate) || 0;
    const scale = Number.parseFloat(style.scale) || 1;
    const centre = left + Number.parseFloat(style.left) + width / 2 + moved;
    return {
      left: centre - (width * scale) / 2,
      right: centre + (width * scale) / 2,
    };
  });
}

async function nameSpan(
  tab: Locator,
): Promise<{ left: number; right: number }> {
  const box = await boxOf(tab);
  return {
    left: box.x + TAB_INLINE_PADDING,
    right: box.x + box.width - TAB_INLINE_PADDING,
  };
}

function expectSameSpan(
  line: { left: number; right: number },
  span: { left: number; right: number },
): void {
  expect(line.left).toBeCloseTo(span.left, LINE_PLACES);
  expect(line.right).toBeCloseTo(span.right, LINE_PLACES);
}

async function holdStill(page: Page, group: string): Promise<void> {
  await page.addInitScript(
    ({ key, still }) => {
      localStorage.setItem(key, still);
    },
    { key: ANIMATIONS_PREFERENCE_KEY, still: group },
  );
}

test.describe(
  "tapping a category on an Android phone or an upright tablet",
  { tag: "@native" },
  () => {
    test.beforeEach(({ page }) => {
      test.skip(
        !hasPhoneForm(page, "android"),
        "only the phone's category tabs move",
      );
    });

    test("brings the covers in from the side the tab sits on", async ({
      page,
    }) => {
      await openLibrary(page);

      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");
      await expect
        .poll(() => played(covers(page)))
        .toEqual(arrivesFrom(COMES_FROM));

      await chosenTab(page, "Manga").tap();
      await expectChosen(page, "Manga");
      await expect
        .poll(() => played(covers(page)))
        .toEqual(arrivesFrom(`-${COMES_FROM}`));
    });

    test("slides the line from the old tab's name to the new one's", async ({
      page,
    }) => {
      await openLibrary(page);
      const all = await nameSpan(chosenTab(page, "All"));

      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");

      const line = chosenTab(page, "Comics");
      expectSameSpan(await lineUnder(line), all);
      await line.evaluate((tab) => {
        for (const slide of tab.getAnimations({ subtree: true })) {
          if (slide.id === "tab-line-slides") {
            slide.finish();
          }
        }
      });
      expectSameSpan(await lineUnder(line), await nameSpan(line));
    });

    test("goes on from where the line had got to when another tab is tapped", async ({
      page,
    }) => {
      await openLibrary(page);
      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");
      const comics = chosenTab(page, "Comics");
      await comics.evaluate((tab, halfway) => {
        for (const slide of tab.getAnimations({ subtree: true })) {
          slide.currentTime = halfway;
        }
      }, FAST_SPATIAL_MS / 8);
      const caught = await lineUnder(comics);

      await chosenTab(page, "Manga").tap();
      await expectChosen(page, "Manga");

      expectSameSpan(await lineUnder(chosenTab(page, "Manga")), caught);
      await expect
        .poll(() => played(covers(page)))
        .toEqual(arrivesFrom(`-${COMES_FROM}`));
    });

    test("opens a series tapped while its covers are still arriving", async ({
      page,
    }) => {
      await openLibrary(page);
      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");
      await expect.poll(() => played(covers(page))).toHaveLength(2);

      await seriesList(page)
        .getByRole("link", { name: LIBRARY[1]?.title ?? "" })
        .first()
        .click();

      await expect(page).toHaveURL(/\/series\//);
    });

    test("hands the covers to a finger that swipes them while they arrive", async ({
      page,
    }) => {
      await openLibrary(page);
      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");
      await expect.poll(() => played(covers(page))).toHaveLength(2);

      const box = await boxOf(seriesList(page));
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 3 };
      const drag = await dispatchedFinger(seriesList(page), middle, {
        steps: SWIPE_STEPS,
      });
      await drag.to(-SWIPED_PX);

      await expect(covers(page)).toHaveCSS(
        "translate",
        `-${String(SWIPED_PX)}px`,
      );
      await expect(covers(page)).toHaveCSS("opacity", "1");
    });

    test("moves nothing when the chosen tab is tapped again", async ({
      page,
    }) => {
      await openLibrary(page);

      await chosenTab(page, "All").tap();
      await expectChosen(page, "All");

      expect(await heldAnimations(page)).toEqual([]);
    });

    test("only fades the covers in under reduced motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openLibrary(page);

      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");

      await expect
        .poll(() => played(covers(page)))
        .toEqual([
          {
            id: "tab-fades-in",
            duration: FADE_REDUCED_MS,
            frames: [{ opacity: "0" }, { opacity: "1" }],
          },
        ]);
      expect(await heldAnimations(page)).toHaveLength(1);
    });

    test("swaps the covers at once with Navigation animations off", async ({
      page,
    }) => {
      await holdStill(page, "navigation");
      await openLibrary(page);

      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");
      await expect(seriesList(page)).toBeVisible();

      expect(await heldAnimations(page)).toEqual([]);
    });

    test("swaps the covers at once when the phone removes animations", async ({
      page,
    }) => {
      await openLibrary(page);
      await expect.poll(() => systemMotions).toBeDefined();
      await systemMotions?.send(true);
      await expect(page.locator(":root")).toHaveAttribute(
        "data-system-motion",
        "removed",
      );

      await chosenTab(page, "Comics").tap();
      await expectChosen(page, "Comics");

      expect(await heldAnimations(page)).toEqual([]);
    });
  },
);

test.describe("a category tapped on an Android tablet", () => {
  test.beforeEach(({ page }) => {
    test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "a tablet's tabs");
  });

  async function openComics(
    page: Page,
    viewport: { readonly width: number; readonly height: number },
  ): Promise<void> {
    await page.setViewportSize(viewport);
    await openLibrary(page);
    await tabs(page).getByRole("tab", { name: "Comics" }).click();
    await expectChosen(page, "Comics");
  }

  test("moves as on a phone while the tablet is upright", async ({ page }) => {
    await openComics(page, UPRIGHT_TABLET);

    await expect
      .poll(() => played(covers(page)))
      .toEqual(arrivesFrom(COMES_FROM));
  });

  test("stays still while the tablet is on its side", async ({ page }) => {
    await openComics(page, TABLET_ON_ITS_SIDE);

    expect(await heldAnimations(page)).toEqual([]);
  });
});
