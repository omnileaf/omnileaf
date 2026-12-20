import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { expect, MEDIUM_MIN_WIDTH, test, viewportOf } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const SERIES = `/series/${sampleSeriesId(21)}`;
const SERIES_TITLE = "Sample Series 21";
const HALF = 0.5;
const PAST_THE_TITLE_PX = 40;
const ONE_DIGIT = 1;

let systemReducedMotions: FakeChannel<boolean> | undefined;

test.use({
  platform: "android",
  backend: {
    ...sampleLibraryOn("android"),
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

test.beforeEach(({ page }) => {
  systemReducedMotions = undefined;
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "only a phone draws Android's top app bar",
  );
});

function bar(page: Page): Locator {
  return page.getByRole("main").locator("header").first();
}

function barTitle(page: Page): Locator {
  return bar(page)
    .locator("span[aria-hidden='true']")
    .filter({ hasText: SERIES_TITLE });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(SERIES);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await expect(bar(page)).toBeVisible();
}

async function scrollTitleUnderBar(page: Page, part: number): Promise<void> {
  await page.getByRole("main").evaluate((main, gone) => {
    const title = main.querySelector("h1");
    const bar = main.querySelector("header");
    if (title === null || bar === null) {
      throw new Error("the series page has no title or no bar");
    }
    const place = title.getBoundingClientRect();
    main.scrollBy({
      top: place.top + place.height * gone - bar.clientHeight,
    });
  }, part);
}

async function scrollPastTitle(page: Page): Promise<void> {
  await scrollTitleUnderBar(page, 1);
  await page.getByRole("main").evaluate((main, more) => {
    main.scrollBy({ top: more });
  }, PAST_THE_TITLE_PX);
}

function opacityOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) =>
    Number(getComputedStyle(element).opacity),
  );
}

function fillOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const colour = getComputedStyle(element).backgroundColor;
    const alpha = /[/,]\s*([\d.]+)\)$/.exec(colour)?.[1];
    if (colour.startsWith("rgb(") || alpha === undefined) {
      return 1;
    }
    return Number(alpha);
  });
}

async function expectShown(page: Page, part: number): Promise<void> {
  await expect.poll(() => fillOf(bar(page))).toBeCloseTo(part, ONE_DIGIT);
  await expect
    .poll(() => opacityOf(barTitle(page)))
    .toBeCloseTo(part, ONE_DIGIT);
}

test("leaves the bar clear over the cover at the top of the page", async ({
  page,
}) => {
  await openSeries(page);

  await expectShown(page, 0);
});

test("fills the bar and shows the title as far as the page's title has gone under it", async ({
  page,
}) => {
  await openSeries(page);

  await scrollTitleUnderBar(page, HALF);

  await expectShown(page, HALF);
});

test("fills the bar and shows the whole title once the page's title has gone under it", async ({
  page,
}) => {
  await openSeries(page);

  await scrollPastTitle(page);

  await expectShown(page, 1);
});

test("follows the scroll back as the page's title comes out again", async ({
  page,
}) => {
  await openSeries(page);
  await scrollPastTitle(page);
  await expectShown(page, 1);

  await page.getByRole("main").evaluate((main) => {
    main.scrollTo({ top: 0 });
  });

  await expectShown(page, 0);
});

test.describe("held still", () => {
  const STILL_BY = [
    {
      name: "reduced motion",
      before: (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
      after: () => Promise.resolve(),
    },
    {
      name: "the phone's Remove animations",
      before: () => Promise.resolve(),
      after: async () => {
        await expect.poll(() => systemReducedMotions).toBeDefined();
        await systemReducedMotions?.send(true);
      },
    },
    {
      name: "Navigation animations off",
      before: (page: Page) =>
        page.addInitScript((key) => {
          localStorage.setItem(key, "navigation");
        }, ANIMATIONS_PREFERENCE_KEY),
      after: () => Promise.resolve(),
    },
  ] as const;

  for (const { name, before, after } of STILL_BY) {
    test(`keeps the bar clear halfway, then swaps it whole, with ${name}`, async ({
      page,
    }) => {
      await before(page);
      await openSeries(page);
      await after();

      await scrollTitleUnderBar(page, HALF);
      await expectShown(page, 0);
      await scrollPastTitle(page);

      await expectShown(page, 1);
    });
  }
});
