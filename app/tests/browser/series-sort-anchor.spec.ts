import type { Locator, Page } from "@playwright/test";

import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { readerBook, servePages } from "./reader-book.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import {
  BOOKS_PER_PAGE,
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
} from "./series-shelf.ts";

const BOOKS = 60;
const PAGED_BOOKS = 250;
const MIDDLE = 30;
const FAR_FROM_THE_FIRST_PAGE = 20;
const UNDER_THE_BARS_PX = 160;
const LIST_START_PX = 260;
const PLACE_SLACK_PX = 2;
const REDUCED_FADE_MS = 150;
const PAST_HALFWAY = 0.6;
const READ = { state: "read" } as const;

interface Held {
  isHolding: boolean;
  readonly waiting: (() => void)[];
}

interface Listed {
  readonly direction: string;
  readonly isFirstPage: boolean;
}

const backSwipes = new BackSwipes();
let shelf = new FakeShelf([]);
let listed: Listed[] = [];
const held: Held = { isHolding: false, waiting: [] };

function release(): void {
  held.isHolding = false;
  for (const answer of held.waiting.splice(0)) {
    answer();
  }
}

async function whenReleased(): Promise<void> {
  if (held.isHolding) {
    await new Promise<void>((answer) => {
      held.waiting.push(answer);
    });
  }
}

test.beforeEach(() => {
  backSwipes.forget();
  held.isHolding = false;
  held.waiting.length = 0;
  listed = [];
  shelf = new FakeShelf(Array.from({ length: BOOKS }, () => READ));
});

const ROWS_BACKEND = {
  ...DEFAULT_BACKEND,
  seriesOverview: (id: string) => shelf.backend().seriesOverview(id),
  seriesBooks: async (
    ...asked: Parameters<typeof DEFAULT_BACKEND.seriesBooks>
  ) => {
    listed.push({
      direction: asked[1].direction,
      isFirstPage: asked[2] === null,
    });
    await whenReleased();
    return shelf.backend().seriesBooks(...asked);
  },
  watchBackSwipes: backSwipes.watch,
  openBook: (id: string) => ({
    ...readerBook({ reading: READ, startPage: 0 }),
    id,
    title: SERIES_TITLE,
    series: SERIES_ID,
    seriesTitle: SERIES_TITLE,
  }),
};

function main(page: Page): Locator {
  return page.getByRole("main");
}

function isTable(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= EXPANDED_MIN_WIDTH;
}

function linkOf(page: Page, index: number): Locator {
  return main(page)
    .getByRole("table", { name: "Books" })
    .or(main(page).getByRole("list", { name: "Books" }))
    .locator(`a[href$="/read/${shelf.idOf(index)}"]`);
}

function rowOf(page: Page, index: number): Locator {
  return (
    isTable(page)
      ? page.getByRole("table", { name: "Books" }).getByRole("row")
      : page.getByRole("list", { name: "Books" }).getByRole("listitem")
  ).filter({ has: page.locator(`a[href$="/read/${shelf.idOf(index)}"]`) });
}

function sortButton(page: Page): Locator {
  return page.getByRole("button", { name: /^Sort: / });
}

/** Waits for the series itself first, as a cold browser can take seconds to start the app once its page has loaded. */
async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await main(page).getByRole("heading", { level: 1 }).waitFor();
}

async function openRows(page: Page): Promise<void> {
  await openSeries(page);
  await expect(rowOf(page, 0)).toBeAttached();
  await sortButton(page).scrollIntoViewIfNeeded();
}

async function chooseOrder(page: Page, name: string): Promise<void> {
  await sortButton(page).click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function topOf(target: Locator): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().top);
}

/** Scrolls until the row stands just under the bars, drawing the rows on the way there. */
async function putUnderTheBars(
  page: Page,
  row: Locator,
  index: number,
): Promise<number> {
  await main(page).evaluate(
    (screen, share) => {
      const list = screen.querySelector(".virtual-rows, tbody");
      if (list === null) {
        throw new Error("no list of books");
      }
      const box = list.getBoundingClientRect();
      screen.scrollBy({ top: box.top + box.height * share });
    },
    index / Math.min(shelf.books.length, BOOKS_PER_PAGE),
  );
  await expect(row).toBeAttached();
  await expect
    .poll(async () => {
      await row.evaluate((element, below) => {
        element
          .closest("main")
          ?.scrollBy({ top: element.getBoundingClientRect().top - below });
      }, UNDER_THE_BARS_PX);
      await framesPassed(page);
      return Math.abs((await topOf(row)) - UNDER_THE_BARS_PX);
    })
    .toBeLessThanOrEqual(PLACE_SLACK_PX);
  return topOf(row);
}

async function barBottom(page: Page): Promise<number> {
  return main(page).evaluate((screen) => {
    const bars = [...screen.querySelectorAll("header, [data-page-toolbar]")];
    return Math.max(...bars.map((one) => one.getBoundingClientRect().bottom));
  });
}

async function firstWholeRow(page: Page, near: number): Promise<number> {
  const bar = await barBottom(page);
  for (let index = near - 3; index <= near; index += 1) {
    const row = rowOf(page, index);
    if ((await row.count()) > 0 && (await topOf(row)) >= bar) {
      return index;
    }
  }
  throw new Error(`no whole row up to ${String(near)}`);
}

/** Chooses an order, holds back its answer and scrolls on to the middle of the list, as a reader does while a slow disk answers. */
async function scrollOnWhileSorting(
  page: Page,
  index = MIDDLE,
): Promise<{ readonly row: Locator; readonly index: number }> {
  held.isHolding = true;
  await chooseOrder(page, "Newest first");
  await expect.poll(() => held.waiting.length).toBeGreaterThan(0);
  await putUnderTheBars(page, rowOf(page, index), index);
  const first = await firstWholeRow(page, index);
  return { row: rowOf(page, first), index: first };
}

async function expectOrder(
  page: Page,
  above: number,
  below: number,
): Promise<void> {
  await expect(rowOf(page, above)).toBeAttached();
  await expect
    .poll(
      async () =>
        (await topOf(rowOf(page, above))) - (await topOf(rowOf(page, below))),
    )
    .toBeLessThan(0);
}

async function still(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((motion) => motion.timeline === document.timeline)
        .map((motion) => motion.finished),
    );
  });
  await framesPassed(page);
}

function checkOf(page: Page, index: number): Locator {
  return page.getByRole("checkbox", {
    name: `Select ${shelf.titleOf(index)}`,
    exact: true,
  });
}

function pickedRow(page: Page, index: number): Locator {
  return main(page)
    .locator(".virtual-rows li, tbody tr")
    .filter({ has: checkOf(page, index) });
}

async function pickFrom(page: Page, index: number): Promise<void> {
  if (isTable(page)) {
    await checkOf(page, index).click();
    return;
  }
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(index)}` })
    .click();
  await panelAtRest(page);
  await page
    .getByRole("dialog", { name: shelf.titleOf(index) })
    .getByRole("button", { name: "Select", exact: true })
    .or(page.getByRole("menuitem", { name: "Select", exact: true }))
    .click();
  await expect(checkOf(page, index)).toBeChecked();
}

interface RowMotion {
  readonly properties: readonly string[];
  readonly duration: number;
}

/** Notes every movement a row starts, which a look once a frame could miss on a busy machine. */
async function watchMotion(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: { properties: string[]; duration: number }[] = [];
    Object.assign(window, { seenRowMotion: seen });
    const animate = Reflect.get(Element.prototype, "animate");
    Element.prototype.animate = function (this: Element, frames, options) {
      const motion = Reflect.apply(animate, this, [frames, options]);
      if (
        this.closest("main .virtual-rows, main tbody") !== null &&
        motion.effect instanceof KeyframeEffect
      ) {
        seen.push({
          properties: motion.effect
            .getKeyframes()
            .flatMap((frame) => Object.keys(frame))
            .filter((name) => ["translate", "opacity"].includes(name)),
          duration: Number(motion.effect.getComputedTiming().duration),
        });
      }
      return motion;
    };
  });
}

async function motionSeen(page: Page): Promise<RowMotion[]> {
  await framesPassed(page);
  return page.evaluate(
    () => Reflect.get(window, "seenRowMotion") as RowMotion[],
  );
}

test.describe(
  "a series' books put in another order",
  { tag: "@native" },
  () => {
    test.use({ backend: ROWS_BACKEND });

    test("keep the title, the controls and the start of the list where they are when the list is seen from its start", async ({
      page,
    }) => {
      await openRows(page);
      await main(page).evaluate((screen, below) => {
        const list = screen.querySelector(".virtual-rows, tbody");
        screen.scrollBy({
          top: (list?.getBoundingClientRect().top ?? 0) - below,
        });
      }, LIST_START_PX);
      await framesPassed(page);
      const place = await topOf(sortButton(page));

      await chooseOrder(page, "Newest first");

      await expect(rowOf(page, BOOKS - 1)).toBeInViewport();
      await still(page);
      expect(await topOf(sortButton(page))).toBeCloseTo(place, 0);
      await expect(rowOf(page, BOOKS - 1)).toBeInViewport();
    });

    test("keep the book at the top of the view in its place once the order comes", async ({
      page,
    }) => {
      await openRows(page);
      const { row, index } = await scrollOnWhileSorting(page);
      const place = await topOf(row);

      release();

      await expectOrder(page, index + 1, index);
      await still(page);
      expect(Math.abs((await topOf(row)) - place)).toBeLessThanOrEqual(
        PLACE_SLACK_PX,
      );
    });

    test("hold that book still on every frame", async ({ page }) => {
      await openRows(page);
      const { row, index } = await scrollOnWhileSorting(page);
      const place = await topOf(row);
      const link = await linkOf(page, index).getAttribute("href");
      await page.evaluate((href) => {
        const seen: number[] = [];
        Object.assign(window, { seenTops: seen });
        const sample = () => {
          const found = document
            .querySelector(`main a[href="${href ?? ""}"]`)
            ?.closest("li, tr");
          seen.push(found?.getBoundingClientRect().top ?? Number.NaN);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }, link);

      release();

      await expectOrder(page, index + 1, index);
      await still(page);
      const seen = await page.evaluate(
        () => Reflect.get(window, "seenTops") as number[],
      );
      expect(
        seen.filter((top) => !(Math.abs(top - place) <= PLACE_SLACK_PX)),
      ).toEqual([]);
    });

    test("keep the focus on the same book, and that book in its place", async ({
      page,
    }) => {
      await openRows(page);
      const { index } = await scrollOnWhileSorting(page);
      const focused = rowOf(page, index + 2);
      const link = linkOf(page, index + 2);
      await link.focus();
      await framesPassed(page);
      const place = await topOf(focused);

      release();

      await expectOrder(page, index + 3, index + 2);
      await expect(link).toBeFocused();
      await still(page);
      expect(Math.abs((await topOf(focused)) - place)).toBeLessThanOrEqual(
        PLACE_SLACK_PX,
      );
    });

    test("end where one change would when the order is changed back before the first answer", async ({
      page,
    }) => {
      await openRows(page);
      held.isHolding = true;
      await chooseOrder(page, "Newest first");
      await expect.poll(() => held.waiting.length).toBe(1);
      await chooseOrder(page, "In order");
      await expect.poll(() => held.waiting.length).toBe(2);
      await putUnderTheBars(page, rowOf(page, MIDDLE), MIDDLE);
      const place = await topOf(rowOf(page, MIDDLE));

      release();

      await still(page);
      expect(await topOf(rowOf(page, MIDDLE))).toBeCloseTo(place, 0);
      await expectOrder(page, MIDDLE, MIDDLE + 1);
    });

    test("come back to the same place when a book is left with the edge swipe", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
      await servePages(page);
      await openRows(page);
      const { row, index } = await scrollOnWhileSorting(page);
      release();
      await expectOrder(page, index + 1, index);
      await still(page);
      const place = await topOf(row);

      await linkOf(page, index).click();
      await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(index)}$`));
      await expect(
        page.getByRole("img", { name: "Page 1", exact: true }),
      ).toBeVisible();
      await backSwipes.send(started(), moved(PAST_HALFWAY), {
        kind: "released",
        progress: PAST_HALFWAY,
        velocity: 0,
      });

      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
      await expect(row).toBeInViewport();
      await still(page);
      expect(Math.abs((await topOf(row)) - place)).toBeLessThanOrEqual(
        PLACE_SLACK_PX,
      );
      await expectOrder(page, index + 1, index);
    });

    test("come back in the new order from a book, with no rows moving", async ({
      page,
    }) => {
      await servePages(page);
      await openRows(page);
      await chooseOrder(page, "Newest first");
      await expect(rowOf(page, BOOKS - 1)).toBeAttached();
      await linkOf(page, BOOKS - 1).click();
      await expect(page).toHaveURL(
        new RegExp(`/read/${shelf.idOf(BOOKS - 1)}$`),
      );

      await page.goBack();

      await expect(rowOf(page, BOOKS - 1)).toBeAttached();
      await watchMotion(page);
      await expectOrder(page, BOOKS - 1, BOOKS - 2);
      expect(await motionSeen(page)).toEqual([]);
    });

    test("keep the books being picked", async ({ page }) => {
      await openRows(page);
      const { index } = await scrollOnWhileSorting(page);
      await pickFrom(page, index + 1);
      await checkOf(page, index + 2).click();
      await checkOf(page, index + 2).focus();
      await framesPassed(page);
      const last = pickedRow(page, index + 2);
      const place = await topOf(last);

      release();

      await expect
        .poll(
          async () =>
            (await topOf(last)) - (await topOf(pickedRow(page, index + 1))),
        )
        .toBeLessThan(0);
      await still(page);
      await expect(checkOf(page, index + 1)).toBeChecked();
      await expect(checkOf(page, index + 2)).toBeChecked();
      await expect(checkOf(page, index + 2)).toBeFocused();
      expect(Math.abs((await topOf(last)) - place)).toBeLessThanOrEqual(
        PLACE_SLACK_PX,
      );
    });

    test("move nearby rows into place together", async ({ page }) => {
      await openRows(page);
      const { index } = await scrollOnWhileSorting(page);
      await watchMotion(page);

      release();

      await expectOrder(page, index + 1, index);
      const seen = await motionSeen(page);
      expect(seen.flatMap(({ properties }) => properties)).toContain(
        "translate",
      );
    });

    test.describe("with motion reduced", () => {
      test.use({ contextOptions: { reducedMotion: "reduce" } });

      test("only fade, and for no longer than 150 ms", async ({ page }) => {
        await openRows(page);
        const { index } = await scrollOnWhileSorting(page);
        await watchMotion(page);

        release();

        await expectOrder(page, index + 1, index);
        const seen = await motionSeen(page);
        expect(seen.length).toBeGreaterThan(0);
        expect(
          seen.filter(
            ({ properties, duration }) =>
              properties.includes("translate") || duration > REDUCED_FADE_MS,
          ),
        ).toEqual([]);
      });
    });

    test("show stand-in names alone on every frame in Screenshot mode", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.screenshotMode",
          JSON.stringify({ activity: { kind: "on" } }),
        );
      });
      await openRows(page);
      const { index } = await scrollOnWhileSorting(page);
      await page.evaluate((title) => {
        const seen: boolean[] = [];
        Object.assign(window, { seenTitles: seen });
        const sample = () => {
          seen.push(document.documentElement.outerHTML.includes(title));
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }, SERIES_TITLE);

      release();

      await expectOrder(page, index + 1, index);
      await still(page);
      const seen = await page.evaluate(
        () => Reflect.get(window, "seenTitles") as boolean[],
      );
      expect(seen.length).toBeGreaterThan(0);
      expect(seen).not.toContain(true);
    });

    test("change at once with the Navigation animations turned off", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.animationsStill", "navigation");
      });
      await openRows(page);
      const { row, index } = await scrollOnWhileSorting(page);
      const place = await topOf(row);
      await watchMotion(page);

      release();

      await expectOrder(page, index + 1, index);
      expect(await motionSeen(page)).toEqual([]);
      expect(Math.abs((await topOf(row)) - place)).toBeLessThanOrEqual(
        PLACE_SLACK_PX,
      );
    });
  },
);

test.describe(
  "a series longer than one page put in another order",
  { tag: "@native" },
  () => {
    test.use({ backend: ROWS_BACKEND });

    test.beforeEach(() => {
      shelf = new FakeShelf(Array.from({ length: PAGED_BOOKS }, () => READ));
    });

    test("reads one page of the new order when the book in view is further on", async ({
      page,
    }) => {
      await openRows(page);
      await scrollOnWhileSorting(page, FAR_FROM_THE_FIRST_PAGE);
      const top = await main(page).evaluate((screen) => screen.scrollTop);

      release();

      await expect(rowOf(page, FAR_FROM_THE_FIRST_PAGE)).toHaveCount(0);
      await still(page);
      expect(
        listed.filter(({ direction }) => direction === "descending"),
      ).toEqual([{ direction: "descending", isFirstPage: true }]);
      expect(
        await main(page).evaluate((screen) => screen.scrollTop),
      ).toBeCloseTo(top, 0);
    });
  },
);

test.describe(
  "a series' covers put in another order",
  { tag: "@native" },
  () => {
    const covers = new SectionShelf(
      [
        ...volumes(...Array.from({ length: BOOKS }, (_, index) => index + 1)),
        ...chapters(999),
      ],
      [{ first: 90, last: 92 }],
    );

    test.use({
      backend: {
        ...covers.backend(),
        seriesBooks: async (
          ...asked: Parameters<typeof DEFAULT_BACKEND.seriesBooks>
        ) => {
          await whenReleased();
          return covers.backend().seriesBooks(...asked);
        },
      },
    });

    test("keep the cover at the top of the view within its row", async ({
      page,
      platform,
      viewport,
    }) => {
      test.skip(
        platform === undefined && (viewport?.width ?? 0) < EXPANDED_MIN_WIDTH,
        "a narrow window of the shared look lists rows, not covers",
      );
      await openSeries(page);
      const listOfCovers = page.getByRole("list", { name: "Volumes" });
      await expect(listOfCovers.getByRole("listitem").first()).toBeVisible();
      held.isHolding = true;
      if (platform === "android") {
        await page.getByRole("button", { name: "Sort and filter" }).click();
        const sheet = page.getByRole("dialog", { name: "Sort and filter" });
        const newest = sheet.getByRole("radio", { name: "Newest first" });
        await settle(sheet);
        await newest.click();
        await expect(newest).toBeChecked();
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
      } else {
        await chooseOrder(page, "Newest first");
      }
      await expect.poll(() => held.waiting.length).toBeGreaterThan(0);
      await main(page).evaluate((screen) => {
        const list = screen.querySelector(".virtual-rows");
        const box = list?.getBoundingClientRect();
        screen.scrollBy({ top: (box?.top ?? 0) + (box?.height ?? 0) / 2 });
      });
      await framesPassed(page);
      const bar = await barBottom(page);
      const top = await listOfCovers.evaluate((list, below) => {
        const whole = [...list.children].find(
          (tile) =>
            tile.querySelector("a[href]") !== null &&
            tile.getBoundingClientRect().top >= below,
        );
        return whole?.querySelector("a[href]")?.getAttribute("href") ?? "";
      }, bar);
      const cover = listOfCovers
        .getByRole("listitem")
        .filter({ has: page.locator(`a[href="${top}"]`) });
      const place = await topOf(cover);
      const index = Number(await cover.getAttribute("aria-posinset"));

      release();

      await expect(cover).not.toHaveAttribute("aria-posinset", String(index));
      await still(page);
      expect(Math.abs((await topOf(cover)) - place)).toBeLessThanOrEqual(
        PLACE_SLACK_PX,
      );
      await expect(cover).toBeInViewport();
    });
  },
);
