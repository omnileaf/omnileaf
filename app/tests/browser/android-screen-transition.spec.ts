import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import type { FakeChannel } from "./fake-backend.ts";
import {
  expect,
  framesPassed,
  hasPhoneForm,
  TABLET_ON_ITS_SIDE,
  test,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const TRAVELLING_COVER = "img[data-travelling-cover]";
const LIBRARY = "/";
const SERIES = `/series/${sampleSeriesId(4)}`;
const SETTINGS = "/settings";
const PRIVACY = "/settings/privacy";
const SPATIAL_MS = 450;
const EFFECTS_MS = 233;
const FAST_EFFECTS_MS = 150;
const FADE_REDUCED_MS = 150;
const SPRING = /^linear\(/;

interface Played {
  readonly duration: number;
  readonly easing: string;
  readonly frames: readonly Readonly<Record<string, string>>[];
}

const backSwipes = new BackSwipes();
let systemReducedMotions: FakeChannel<boolean> | undefined;

test.use({
  platform: "android",
  backend: {
    ...sampleLibraryOn("android"),
    watchBackSwipes: backSwipes.watch,
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

test.beforeEach(async ({ page }) => {
  backSwipes.forget();
  systemReducedMotions = undefined;
  await holdScriptedAnimations(page);
  await serveSampleArt(page);
});

function main(page: Page): Locator {
  return page.getByRole("main");
}

function outgoing(page: Page): Locator {
  return page.locator("[data-outgoing-screen]");
}

function backLink(page: Page): Locator {
  return main(page).locator("a[data-back-link]");
}

function played(locator: Locator): Promise<Played[]> {
  return locator.evaluate((element) =>
    element
      .getAnimations()
      .filter((animation) => animation.constructor === Animation)
      .map((animation) => {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect)) {
          throw new Error("a scripted animation without keyframes");
        }
        const timing = effect.getTiming();
        return {
          duration: Number(timing.duration),
          easing: timing.easing ?? "",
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
        };
      }),
  );
}

async function showScreen(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(
    main(page).getByRole("heading", { level: 1 }).first(),
  ).toBeAttached();
}

function travellingCover(page: Page): Locator {
  return page.locator(TRAVELLING_COVER);
}

async function tapCover(page: Page): Promise<void> {
  const cover = main(page).locator(`a[href='${SERIES}'][data-pickable-link]`);
  await expect
    .poll(() =>
      cover
        .locator("img")
        .first()
        .evaluate(
          (image) =>
            image instanceof HTMLImageElement &&
            image.complete &&
            image.naturalWidth > 0 &&
            Number(getComputedStyle(image).opacity) > 0,
        ),
    )
    .toBe(true);
  await cover.first().click();
  await expect(page).toHaveURL(SERIES);
}

async function openTab(page: Page, name: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name })
    .click();
}

async function openInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page).toHaveURL(path);
}

async function reportSystemReducedMotion(isReduced: boolean): Promise<void> {
  await expect.poll(() => systemReducedMotions).toBeDefined();
  await systemReducedMotions?.send(isReduced);
}

async function expectStill(page: Page): Promise<void> {
  expect(await played(main(page))).toEqual([]);
  await expect(outgoing(page)).toHaveCount(0);
}

test.describe("on an Android phone or an upright tablet", () => {
  test.beforeEach(({ page }) => {
    test.skip(
      !hasPhoneForm(page, "android"),
      "only the phone's form moves its screens",
    );
  });

  test("slides a series in from the right and fades it in on the spatial spring", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);

    await openInApp(page, SERIES);

    const [arriving] = await played(main(page));
    expect(arriving?.duration).toBe(SPATIAL_MS);
    expect(arriving?.easing).toMatch(SPRING);
    expect(arriving?.frames).toEqual([
      { translate: "30px", opacity: "0" },
      { translate: "0px", opacity: "1" },
    ]);
  });

  test("slides the Library out to the left and fades it out on fast effects", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);

    await openInApp(page, SERIES);

    await expect(outgoing(page)).toContainText("Sample Series");
    const leaving = await played(outgoing(page));
    expect(
      leaving.map(({ duration, frames }) => ({ duration, frames })),
    ).toEqual([
      {
        duration: FAST_EFFECTS_MS,
        frames: [{ opacity: "1" }, { opacity: "0" }],
      },
      {
        duration: SPATIAL_MS,
        frames: [{ translate: "0px" }, { translate: "-30px" }],
      },
    ]);
    expect(leaving.map(({ easing }) => easing)).toEqual([
      expect.stringMatching(SPRING),
      expect.stringMatching(SPRING),
    ]);
  });

  test("brings the Library back from the left as the series leaves to the right", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await openInApp(page, SERIES);

    await page.goBack();
    await expect(page).toHaveURL(LIBRARY);

    const [arriving] = await played(main(page));
    expect(arriving?.frames).toEqual([
      { translate: "-30px", opacity: "0" },
      { translate: "0px", opacity: "1" },
    ]);
    const leaving = await played(outgoing(page));
    expect(leaving.at(-1)?.frames).toEqual([
      { translate: "0px" },
      { translate: "30px" },
    ]);
  });

  test("brings the Library back the same way after Android's Back key, which starts a back that never moves", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await openInApp(page, SERIES);
    await backSwipes.send(started());

    await page.goBack();
    await expect(page).toHaveURL(LIBRARY);

    const [arriving] = await played(main(page));
    expect(arriving?.frames).toEqual([
      { translate: "-30px", opacity: "0" },
      { translate: "0px", opacity: "1" },
    ]);
    const leaving = await played(outgoing(page));
    expect(leaving.at(-1)?.frames).toEqual([
      { translate: "0px" },
      { translate: "30px" },
    ]);
  });

  test("slides a settings page in from Settings", async ({ page }) => {
    await showScreen(page, SETTINGS);

    await openInApp(page, PRIVACY);

    const [arriving] = await played(main(page));
    expect(arriving?.frames[0]).toEqual({ translate: "30px", opacity: "0" });
  });

  test("fades the rest of a series in, rising, under the cover that travels to it", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);

    await tapCover(page);

    await expect(travellingCover(page)).toBeVisible();
    const [arriving, ...others] = await played(main(page));
    expect(arriving?.duration).toBe(EFFECTS_MS);
    expect(arriving?.easing).toMatch(SPRING);
    expect(arriving?.frames).toEqual([
      { translate: "0px 16px", opacity: "0" },
      { translate: "0px", opacity: "1" },
    ]);
    expect(others).toEqual([]);
    await expect(outgoing(page)).toHaveCount(0);
    await expect(main(page).locator(TRAVELLING_COVER)).toHaveCount(0);
  });

  test("keeps the cover travelling while the series rises under it", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await tapCover(page);
    await expect(travellingCover(page)).toBeVisible();

    for (const partWay of [17.3, 41.9, 96.7]) {
      await main(page).evaluate((element, at) => {
        for (const animation of element.getAnimations()) {
          if (animation.constructor === Animation) {
            animation.currentTime = at;
          }
        }
      }, partWay);
      await framesPassed(page);
      await expect(travellingCover(page)).toHaveCount(1);
    }
  });

  test("lands the travelling cover where the series' own cover comes to rest", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await tapCover(page);
    await expect(travellingCover(page)).toBeVisible();

    await framesPassed(page);
    const landing = await travellingCover(page).evaluate((cover) => {
      const [flight] = cover.getAnimations();
      const { duration } = flight?.effect?.getComputedTiming() ?? {};
      if (flight !== undefined) {
        flight.currentTime = Number(duration) - 0.01;
      }
      return cover.getBoundingClientRect().toJSON() as DOMRect;
    });
    await main(page).evaluate((element) => {
      for (const animation of element.getAnimations()) {
        animation.finish();
      }
    });

    const resting = await main(page)
      .locator('img[data-cover-endpoint="heading"]')
      .boundingBox();
    expect(landing.x).toBeCloseTo(resting?.x ?? Number.NaN, 0);
    expect(landing.y).toBeCloseTo(resting?.y ?? Number.NaN, 0);
    expect(landing.width).toBeCloseTo(resting?.width ?? Number.NaN, 0);
  });

  test("fades the shelf back in around the cover returning to it", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await tapCover(page);
    await expect(travellingCover(page)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(LIBRARY);

    await expect(travellingCover(page)).toBeVisible();
    const returning = await played(main(page));
    expect(returning.map(({ duration, frames }) => [duration, frames])).toEqual(
      [[EFFECTS_MS, [{ opacity: "0" }, { opacity: "1" }]]],
    );
  });

  test("only cross-fades the two screens under reduced motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await showScreen(page, LIBRARY);

    await openInApp(page, SERIES);

    const [arriving] = await played(main(page));
    expect([arriving?.duration, arriving?.frames]).toEqual([
      FADE_REDUCED_MS,
      [{ opacity: "0" }, { opacity: "1" }],
    ]);
    const leaving = await played(outgoing(page));
    expect(
      leaving.map(({ duration, frames }) => ({ duration, frames })),
    ).toEqual([
      {
        duration: FADE_REDUCED_MS,
        frames: [{ opacity: "1" }, { opacity: "0" }],
      },
    ]);
  });

  test("keeps both screens still once the phone removes animations", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await reportSystemReducedMotion(true);

    await openInApp(page, SERIES);

    await expectStill(page);
  });

  test("keeps both screens still with Navigation animations off", async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "navigation");
    }, ANIMATIONS_PREFERENCE_KEY);
    await showScreen(page, LIBRARY);

    await openInApp(page, SERIES);

    await expectStill(page);
  });

  test("lets a tap while the series arrives act on the series", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await openInApp(page, SERIES);
    expect(await played(main(page))).toHaveLength(1);

    await backLink(page).click();

    await expect(page).toHaveURL(LIBRARY);
  });

  test("fades a tab's page in from just under its size, and nothing else", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);

    await openTab(page, "Browse");
    await expect(page).toHaveURL("/browse");

    const [arriving, ...others] = await played(main(page));
    expect(arriving?.duration).toBe(EFFECTS_MS);
    expect(arriving?.easing).toMatch(SPRING);
    expect(arriving?.frames).toEqual([
      { scale: "0.98", opacity: "0" },
      { scale: "1", opacity: "1" },
    ]);
    expect(others).toEqual([]);
    await expect(outgoing(page)).toHaveCount(0);
  });

  test("takes a tap on another tab while the last one's page is still arriving", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await openTab(page, "Browse");
    await expect(page).toHaveURL("/browse");
    expect(await played(main(page))).toHaveLength(1);

    await openTab(page, "History");

    await expect(page).toHaveURL("/history");
    expect(await played(main(page))).toHaveLength(1);
  });

  test("only fades a tab's page in under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await showScreen(page, LIBRARY);

    await openTab(page, "Browse");
    await expect(page).toHaveURL("/browse");

    const [arriving] = await played(main(page));
    expect([arriving?.duration, arriving?.frames]).toEqual([
      FADE_REDUCED_MS,
      [{ opacity: "0" }, { opacity: "1" }],
    ]);
  });

  test("swaps tabs at once with Navigation animations off", async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "navigation");
    }, ANIMATIONS_PREFERENCE_KEY);
    await showScreen(page, LIBRARY);

    await openTab(page, "Browse");
    await expect(page).toHaveURL("/browse");

    await expectStill(page);
  });

  test("swaps tabs at once when the phone removes animations", async ({
    page,
  }) => {
    await showScreen(page, LIBRARY);
    await reportSystemReducedMotion(true);

    await openTab(page, "Browse");
    await expect(page).toHaveURL("/browse");

    await expectStill(page);
  });

  test("leaves going back with the back gesture to the gesture's own settle", async ({
    page,
  }) => {
    await showScreen(page, SETTINGS);
    await openInApp(page, PRIVACY);
    await backSwipes.send(started());
    await backSwipes.send(moved(1));

    await page.goBack();
    await expect(page).toHaveURL(SETTINGS);

    await expectStill(page);
  });
});

test("keeps the screens of a tablet on its side still", async ({ page }) => {
  await page.setViewportSize(TABLET_ON_ITS_SIDE);
  await showScreen(page, LIBRARY);

  await openInApp(page, SERIES);

  await expectStill(page);
});

for (const [way, goBack] of [
  ["the page's own button", (page: Page) => backLink(page).click()],
  ["the system's back", (page: Page) => page.goBack()],
] as const) {
  test(`keeps the screens of a tablet on its side still going back to the Library with ${way}`, async ({
    page,
  }) => {
    await page.setViewportSize(TABLET_ON_ITS_SIDE);
    await showScreen(page, LIBRARY);
    await openInApp(page, SERIES);
    await expect(backLink(page)).toBeVisible();

    await goBack(page);

    await expect(page).toHaveURL(LIBRARY);
    await expectStill(page);
  });
}

test.describe("on an iPhone", () => {
  test.use({ platform: "ios", backend: sampleLibraryOn("ios") });

  test("keeps the screens as they were", async ({ page }) => {
    await showScreen(page, LIBRARY);

    await openInApp(page, SERIES);

    await expectStill(page);
  });
});
