import type { Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  fakeAppInfo,
  framesOrAMomentPassed,
  MEDIUM_MIN_WIDTH,
  test,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { jumpPartway, strayCovers } from "./steady-scroll.ts";
import { mainOf, tabOf } from "./tap-open-tab.ts";
import { TWO_LINES, UnevenLibrary } from "./uneven-library.ts";

const HOLDS = {
  series: sampleSeries(600).map((series) => ({
    ...series,
    title:
      series.localNumber > 60 && series.localNumber % 40 < 12
        ? `${TWO_LINES} ${String(series.localNumber)}`
        : `Tale ${String(series.localNumber)}`,
  })),
};
const library = new UnevenLibrary(HOLDS);
const RESTS_FOR_MS = 500;
const FLUNG_FROM = 0.25;
const NEAR_THE_END = 0.95;
const WITHIN_A_SCREEN_PX = 600;
const SOME_SCREENS_PX = 3000;
const STARTS = [0.9, 0.5, 0.25, 0.1];
const DISPLAYS = { covers: "covers", "a list": "list" } as const;

test.beforeEach(() => {
  library.reset(HOLDS);
});

async function openLibrary(
  page: Page,
  display: (typeof DISPLAYS)[keyof typeof DISPLAYS],
): Promise<void> {
  library.view = { ...DEFAULT_LIBRARY_VIEW, display };
  await page.goto("/");
  await expect(firstCover(page)).toBeVisible();
  await framesOrAMomentPassed(page);
}

function firstCover(page: Page) {
  return mainOf(page).locator('li[aria-posinset="1"]');
}

/** Where the page comes to rest, once it has stood still for a while. */
function restingTop(page: Page): Promise<number> {
  return mainOf(page).evaluate(
    (main, stillFor) =>
      new Promise<number>((resolve) => {
        let top = main.scrollTop;
        let since = performance.now();
        const look = (now: number): void => {
          if (main.scrollTop !== top) {
            top = main.scrollTop;
            since = now;
          }
          if (now - since >= stillFor) {
            resolve(top);
          } else {
            requestAnimationFrame(look);
          }
        };
        requestAnimationFrame(look);
      }),
    RESTS_FOR_MS,
  );
}

/** Starts from places partway down whose covers above were never all drawn. */
async function restsFrom(
  page: Page,
  goToTop: () => Promise<void>,
): Promise<readonly { readonly top: number; readonly first: number }[]> {
  const rests: { top: number; first: number }[] = [];
  for (const share of STARTS) {
    await jumpPartway(page, share);
    await strayCovers(page, { px: -300, count: 4 });
    await goToTop();
    const top = await restingTop(page);
    const first = await firstCover(page).evaluate(
      (cover) => cover.getBoundingClientRect().top,
    );
    rests.push({ top, first });
  }
  return rests;
}

/** Scrolls up a little every frame, as a flung page does, and stops within reach of where it is told without letting the page rest. */
function moveUpTo(page: Page, reach: number): Promise<void> {
  return mainOf(page).evaluate(
    (main, [until, step]) =>
      new Promise<void>((resolve) => {
        const move = (): void => {
          if (main.scrollTop <= until) {
            resolve();
            return;
          }
          main.scrollBy({ top: -step, behavior: "instant" });
          requestAnimationFrame(move);
        };
        requestAnimationFrame(move);
      }),
    [reach, 180] as const,
  );
}

for (const platform of ["android", "ios"] as const) {
  test.describe(`on ${platform}`, () => {
    test.skip(
      ({ viewport }) => (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
      "only a phone's tabs take the page up",
    );
    test.use({
      platform,
      backend: { ...library.backend(), appInfo: () => fakeAppInfo(platform) },
    });

    for (const [name, display] of Object.entries(DISPLAYS)) {
      test(`a tap on the open tab takes ${name} all the way to the first`, async ({
        page,
      }) => {
        await openLibrary(page, display);
        const first = (await firstCover(page).boundingBox())?.y ?? Number.NaN;

        const rests = await restsFrom(page, () =>
          tabOf(page, "Library").dispatchEvent("click"),
        );

        expect(rests).toEqual(STARTS.map(() => ({ top: 0, first })));
      });
    }

    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`a tap while the page still moves takes it there too, with ${reducedMotion} for motion`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion });
        await openLibrary(page, "covers");
        const first = (await firstCover(page).boundingBox())?.y ?? Number.NaN;
        await jumpPartway(page, FLUNG_FROM);

        await moveUpTo(page, WITHIN_A_SCREEN_PX);
        await tabOf(page, "Library").dispatchEvent("click");

        expect(await restingTop(page)).toBe(0);
        expect((await firstCover(page).boundingBox())?.y).toBe(first);
      });
    }

    for (const left of [30, 200]) {
      test(`a tap on the open tab takes the page there as only ${String(left)} series are left on the way`, async ({
        page,
      }) => {
        await openLibrary(page, "covers");
        await jumpPartway(page, NEAR_THE_END);

        await tabOf(page, "Library").dispatchEvent("click");
        library.change((all) => all.slice(0, left));
        await emitFakeEvent(page, "library-changed", null);
        await expect(
          mainOf(page)
            .locator(`li[aria-setsize="${String(left)}"]`)
            .first(),
        ).toBeAttached();

        expect(await restingTop(page)).toBe(0);
      });
    }

    test("the scroll handle pulled to the top takes the page there", async ({
      page,
    }) => {
      await openLibrary(page, "covers");
      await jumpPartway(page, FLUNG_FROM);
      await mainOf(page).dispatchEvent("wheel");
      await moveUpTo(page, SOME_SCREENS_PX);
      const handle = await boxOf(page.locator("[data-fast-scroll-handle]"));
      const x = handle.x + handle.width / 2;
      let y = handle.y + handle.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      while (
        (await mainOf(page).evaluate(({ scrollTop }) => scrollTop)) >
        WITHIN_A_SCREEN_PX
      ) {
        y -= 1;
        await page.mouse.move(x, y);
      }
      await framesOrAMomentPassed(page);
      await page.mouse.move(x, 0);

      expect(await restingTop(page)).toBe(0);
      await page.mouse.up();
    });
  });
}

test.describe("with a keyboard", () => {
  test.skip(
    ({ isMobile, browserName }) => isMobile || browserName !== "chromium",
    "only Chromium scrolls a part of the page by key",
  );
  test.use({
    platform: "linux",
    backend: { ...library.backend(), appInfo: () => fakeAppInfo("linux") },
  });

  for (const [name, display] of Object.entries(DISPLAYS)) {
    test(`Home takes ${name} all the way to the first`, async ({ page }) => {
      await openLibrary(page, display);
      const first = (await firstCover(page).boundingBox())?.y ?? Number.NaN;
      await mainOf(page).focus();

      const rests = await restsFrom(page, () => page.keyboard.press("Home"));

      expect(rests).toEqual(STARTS.map(() => ({ top: 0, first })));
    });
  }
});
