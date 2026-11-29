import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const VOLUME_NUMBERS = Array.from({ length: 30 }, (_, index) => index + 1);
const CHAPTER_NUMBERS = Array.from({ length: 40 }, (_, index) => index + 101);
const SPECIALS: ShelvedBook[] = [
  { kind: "special", title: "Summer Short" },
  { kind: "special", title: "Art Book" },
];
const SCROLLED_PAST_TABS_PX = 400;
const WIDE_ENOUGH_FOR_TABS = 1100;
const SETTLED_FRAMES = 30;

interface Watch {
  readonly lowest: number;
  readonly last: number;
}

function tabs(page: Page): Locator {
  return page.getByRole("tablist", { name: "Kinds of book" });
}

function scroller(page: Page): Locator {
  return page.getByRole("main");
}

async function openScrolledSeries(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) >= 600) {
    await page.setViewportSize({
      width: Math.max(page.viewportSize()?.width ?? 0, WIDE_ENOUGH_FOR_TABS),
      height: page.viewportSize()?.height ?? 800,
    });
  }
  await page.goto(`/series/${SERIES_ID}`);
  await expect(tabs(page)).toBeVisible();
  await expect(
    page.getByRole("tabpanel").getByRole("listitem").first(),
  ).toBeVisible();
  await scroller(page).evaluate(async (main, past) => {
    const tablist = document.querySelector('[role="tablist"]');
    if (!(tablist instanceof HTMLElement)) {
      throw new Error("no tabs");
    }
    const top =
      tablist.getBoundingClientRect().top -
      main.getBoundingClientRect().top +
      main.scrollTop;
    main.scrollTo({ top: top + past });
    await new Promise((settled) => requestAnimationFrame(settled));
  }, SCROLLED_PAST_TABS_PX);
}

async function watchScroll(page: Page): Promise<void> {
  await scroller(page).evaluate((main) => {
    const seen: number[] = [];
    Object.assign(window, { seenScrollTops: seen });
    const sample = () => {
      seen.push(main.scrollTop);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

async function watched(page: Page): Promise<Watch> {
  return page.evaluate(async (frames) => {
    for (let frame = 0; frame < frames; frame += 1) {
      await new Promise((settled) => requestAnimationFrame(settled));
    }
    const seen = Reflect.get(window, "seenScrollTops") as number[];
    return { lowest: Math.min(...seen), last: seen.at(-1) ?? 0 };
  }, SETTLED_FRAMES);
}

async function choose(page: Page, name: string, hasTouch: boolean) {
  const tab = tabs(page).getByRole("tab", { name: new RegExp(`^${name}`) });
  await tab.evaluate((element) => {
    element.scrollIntoView({ block: "nearest" });
  });
  if (hasTouch) {
    await tab.tap();
  } else {
    await tab.click();
  }
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

async function bottomOf(page: Page): Promise<number> {
  return scroller(page).evaluate(
    (main) => main.scrollHeight - main.clientHeight,
  );
}

test.describe(
  "changing a series' section tab after scrolling down",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf([
      ...volumes(...VOLUME_NUMBERS),
      ...chapters(...CHAPTER_NUMBERS),
      ...SPECIALS,
    ]);
    test.use({ backend: shelf.backend() });

    test.beforeEach(({ platform, viewport }) => {
      test.skip(
        platform === undefined && (viewport?.width ?? 0) < 600,
        "a narrow window of the shared look keeps one list without tabs",
      );
    });

    test("keeps the page where it is on every frame when the next tab is long enough", async ({
      page,
      hasTouch,
    }) => {
      await openScrolledSeries(page);
      await tabs(page).evaluate((list) => {
        list.scrollIntoView({ block: "nearest" });
      });
      const place = await scroller(page).evaluate((main) => main.scrollTop);
      expect(place).toBeGreaterThan(0);
      await watchScroll(page);

      await choose(page, "Chapters", hasTouch);

      const seen = await watched(page);
      expect({ lowest: seen.lowest, last: seen.last }).toEqual({
        lowest: place,
        last: place,
      });
    });

    test("settles at the end of a shorter tab's list, not at the top", async ({
      page,
      hasTouch,
    }) => {
      await openScrolledSeries(page);
      await tabs(page).evaluate((list) => {
        list.scrollIntoView({ block: "nearest" });
      });
      const place = await scroller(page).evaluate((main) => main.scrollTop);
      await watchScroll(page);

      await choose(page, "Specials", hasTouch);

      const seen = await watched(page);
      const end = await bottomOf(page);
      expect(seen.last).toBe(Math.min(place, end));
      expect(seen.lowest).toBe(seen.last);
      expect(seen.last).toBeGreaterThan(0);
    });

    test("keeps the page where it is when the arrow keys change the tab", async ({
      page,
    }) => {
      await openScrolledSeries(page);
      await tabs(page).evaluate((list) => {
        list.scrollIntoView({ block: "nearest" });
      });
      const place = await scroller(page).evaluate((main) => main.scrollTop);
      await tabs(page)
        .getByRole("tab", { selected: true })
        .evaluate((tab) => {
          tab.focus({ preventScroll: true });
        });
      await watchScroll(page);

      await page.keyboard.press("ArrowRight");
      await expect(
        tabs(page).getByRole("tab", { name: /^Chapters/ }),
      ).toHaveAttribute("aria-selected", "true");

      const seen = await watched(page);
      expect({ lowest: seen.lowest, last: seen.last }).toEqual({
        lowest: place,
        last: place,
      });
    });
  },
);
