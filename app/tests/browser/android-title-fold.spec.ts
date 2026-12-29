import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { pageTitle, TITLE_WHOLE_AT_TOP } from "../app/page-title.ts";
import {
  boxOf,
  expect,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const STATUS_BAR = 24;
const SHORT_PHONE = { width: 390, height: 480 };
const WIDER_SCREENS = [
  { change: "a phone unfolds", width: 700, height: 480 },
  { change: "a phone turns on its side", width: 1024, height: 480 },
] as const;
const FLICK_FRAMES = 12;
const FLICK_STEP = 60;
const HALF = 0.5;
const ONE_DIGIT = 1;
const INSIDE_THE_TITLE = 6;

interface LargeTitle {
  readonly route: string;
  readonly title: string;
  /** Whether a wider screen has no such page. */
  readonly isPhoneOnly?: boolean;
}

const LARGE_TITLES: readonly LargeTitle[] = [
  { route: "/", title: "Library" },
  { route: "/creator/Author%20A", title: "Author A" },
  { route: "/settings/backups", title: "Backups", isPhoneOnly: true },
  { route: "/settings/storage", title: "Storage" },
  { route: "/settings/about/licences", title: "Open-source licences" },
  { route: `/series/${sampleSeriesId(21)}`, title: "Sample Series 21" },
  { route: `/series/${sampleSeriesId(21)}/volume/1`, title: "Volume 1" },
];

test.use({
  platform: "android",
  backend: { ...sampleLibraryOn("android") },
});

test.beforeEach(({ page }) => {
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "only a phone draws Android's large titles",
  );
});

function largeTitle(page: Page, title: string): Locator {
  return page.getByRole("heading", { level: 1, name: title });
}

function bar(page: Page): Locator {
  return page
    .getByRole("main")
    .locator("[data-title-bar], header")
    .filter({ visible: true })
    .first();
}

function barTitle(page: Page, title: string): Locator {
  return bar(page)
    .locator("> span[aria-hidden='true']")
    .filter({ hasText: title });
}

async function open(page: Page, route: string, title: string): Promise<void> {
  await page.setViewportSize(SHORT_PHONE);
  await page.addInitScript((top) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-top",
        `${String(top)}px`,
      );
    });
  }, STATUS_BAR);
  await page.goto(route);
  await expect(largeTitle(page, title)).toBeVisible();
  await expect(bar(page)).toBeVisible();
}

async function scrollHalfUnderBar(page: Page, title: string): Promise<void> {
  const foot = await footOf(bar(page));
  const place = await boxOf(largeTitle(page, title));
  await page.getByRole("main").evaluate(
    (main, by) => {
      main.scrollBy({ top: by });
    },
    place.y + place.height * HALF - foot,
  );
}

async function footOf(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.y + box.height;
}

/** Whether the title is drawn at a height on the screen, whatever lies over it there. */
async function isDrawnAt(title: Locator, y: number): Promise<boolean> {
  return title.evaluate((heading, at) => {
    const words = document.createRange();
    words.selectNodeContents(heading);
    const { left } = words.getBoundingClientRect();
    return document.elementsFromPoint(left + 2, at).includes(heading);
  }, y);
}

function opacityOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) =>
    Number(getComputedStyle(element).opacity),
  );
}

/** The least scroll that takes the whole title under the bar. */
async function scrollThatFolds(page: Page, title: string): Promise<number> {
  return Math.ceil(
    (await footOf(largeTitle(page, title))) - (await footOf(bar(page))),
  );
}

async function scrollTo(page: Page, top: number): Promise<void> {
  await page.getByRole("main").evaluate((main, to) => {
    main.scrollTo({ top: to });
  }, top);
}

/** What a device test finds of a page's title, leaving out what its driver counts as hidden for being see-through. */
async function titlesFoundOnDevice(
  page: Page,
  title: string,
): Promise<string[]> {
  return page.locator(`xpath=${pageTitle(title).value}`).evaluateAll((found) =>
    found
      .filter((element) => {
        for (
          let part: Element | null = element;
          part !== null;
          part = part.parentElement
        ) {
          if (getComputedStyle(part).opacity === "0") {
            return false;
          }
        }
        return true;
      })
      .map((element) => element.localName),
  );
}

function isTitleWholeAtTop(page: Page): Promise<unknown> {
  return page.evaluate(`(() => { ${TITLE_WHOLE_AT_TOP} })()`);
}

/** How often the page asks where its title is while a finger flicks on, one scroll each frame. */
async function titleReadsDuringFlick(title: Locator): Promise<number> {
  return title.evaluate(
    async (heading, [frames, step]) => {
      let reads = 0;
      const read = heading.getBoundingClientRect.bind(heading);
      heading.getBoundingClientRect = () => {
        reads += 1;
        return read();
      };
      for (let frame = 0; frame < frames; frame += 1) {
        heading.closest("main")?.scrollBy({ top: step, behavior: "instant" });
        await new Promise((next) => requestAnimationFrame(next));
      }
      return reads;
    },
    [FLICK_FRAMES, FLICK_STEP] as const,
  );
}

test("asks nothing about the library's title during a flick once it has gone", async ({
  page,
}) => {
  await open(page, "/", "Library");
  const heading = largeTitle(page, "Library");
  await scrollTo(page, FLICK_STEP * 4);
  await expect(barTitle(page, "Library")).toHaveCSS("opacity", "1");
  await framesPassed(page);

  expect(await titleReadsDuringFlick(heading)).toBe(0);

  await scrollTo(page, 0);
  await scrollHalfUnderBar(page, "Library");
  await expect.poll(() => opacityOf(heading)).toBeCloseTo(HALF, ONE_DIGIT);
});

test("a device test tells a title folded away at the top of its page", async ({
  page,
}) => {
  await open(page, "/", "Library");

  await largeTitle(page, "Library").evaluate((heading) => {
    heading.style.opacity = "0";
  });

  expect(await isTitleWholeAtTop(page)).toBe(false);
});

for (const { route, title, isPhoneOnly = false } of LARGE_TITLES) {
  test(`cuts the large title off at the bar's foot and fades it into the bar on ${route}`, async ({
    page,
  }) => {
    await open(page, route, title);
    const heading = largeTitle(page, title);

    await scrollHalfUnderBar(page, title);

    await expect.poll(() => opacityOf(heading)).toBeCloseTo(HALF, ONE_DIGIT);
    await expect
      .poll(() => opacityOf(barTitle(page, title)))
      .toBeCloseTo(HALF, ONE_DIGIT);
    const foot = await footOf(bar(page));
    expect(await isDrawnAt(heading, foot - INSIDE_THE_TITLE)).toBe(false);
    expect(await isDrawnAt(heading, foot + INSIDE_THE_TITLE)).toBe(true);
  });

  test(`draws the large title whole again back at the top on ${route}`, async ({
    page,
  }) => {
    await open(page, route, title);
    const heading = largeTitle(page, title);
    await scrollHalfUnderBar(page, title);
    await expect.poll(() => opacityOf(heading)).toBeLessThan(1);

    await page.getByRole("main").evaluate((main) => {
      main.scrollTo({ top: 0 });
    });

    await expect(heading).toHaveCSS("opacity", "1");
    await expect(heading).toHaveCSS("clip-path", "none");
    await expect(barTitle(page, title)).toHaveCSS("opacity", "0");
  });

  test(`shows a device test one title on ${route}, on the page and then in the bar, and a screen reader one heading`, async ({
    page,
  }) => {
    await open(page, route, title);
    const headings = page.getByRole("heading", { level: 1 });
    expect(await titlesFoundOnDevice(page, title)).toEqual(["h1"]);
    expect(await isTitleWholeAtTop(page)).toBe(true);

    await scrollTo(page, await scrollThatFolds(page, title));

    await expect.poll(() => titlesFoundOnDevice(page, title)).toEqual(["span"]);
    expect(await isTitleWholeAtTop(page)).toBe(true);
    await expect(headings).toHaveCount(1);
    await expect(headings).toHaveAccessibleName(title);
  });

  test(`cuts the large title off without a fade on ${route} with Navigation animations off`, async ({
    page,
  }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "navigation");
    }, ANIMATIONS_PREFERENCE_KEY);
    await open(page, route, title);
    const heading = largeTitle(page, title);

    await scrollHalfUnderBar(page, title);

    const foot = await footOf(bar(page));
    await expect
      .poll(() => isDrawnAt(heading, foot - INSIDE_THE_TITLE))
      .toBe(false);
    expect(await isDrawnAt(heading, foot + INSIDE_THE_TITLE)).toBe(true);
    await expect(heading).toHaveCSS("opacity", "1");
    await expect(barTitle(page, title)).toHaveCSS("opacity", "0");
  });

  for (const { change, width, height } of isPhoneOnly ? [] : WIDER_SCREENS) {
    test(`draws the title whole on ${route} once ${change}, and folds it again after`, async ({
      page,
    }) => {
      await open(page, route, title);
      const heading = largeTitle(page, title);
      await scrollHalfUnderBar(page, title);
      await expect.poll(() => opacityOf(heading)).toBeCloseTo(HALF, ONE_DIGIT);

      await page.setViewportSize({ width, height });
      await scrollTo(page, 0);

      await expect(heading).toHaveCSS("opacity", "1");
      await expect(heading).toHaveCSS("clip-path", "none");

      await page.setViewportSize(SHORT_PHONE);
      await scrollTo(page, 0);
      await scrollHalfUnderBar(page, title);

      await expect.poll(() => opacityOf(heading)).toBeCloseTo(HALF, ONE_DIGIT);
    });
  }
}
