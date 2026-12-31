import type { Locator, Page } from "@playwright/test";

import { BackSwipes } from "./back-swipe.ts";
import {
  accessibilityViolations,
  type Box,
  boxesOverlap,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  tabTo,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import {
  expectEveryFrameWhereItWas,
  recordFrames,
  type RowPlace,
  scrollUntilShown,
} from "./list-frames.ts";
import {
  NOT_STARTED,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const IPHONE = { width: 390, height: 844 };
const NARROWEST_IPHONE = { width: 320, height: 568 };
const IPHONE_ON_ITS_SIDE = { width: 700, height: 360 };
const TOUCH_TARGET = 44;
const ROUND_BUTTON = 34;
const GAP_UNDER_LINE = 10;
const PAGE_EDGE = 16;
const COVERS_COUNTED = 30;
const COVER_FAR_DOWN = 20;
const COVER_LINKS = "main a[href^='/read/']";
const PAST_HALFWAY = 0.6;
const READ = { state: "read" } as const;

const VOLUMES_WITH_TWO_READ: readonly ShelvedBook[] = volumes(
  1,
  2,
  3,
  4,
  5,
).map((book, index) => (index < 2 ? { ...book, reading: READ } : book));

function count(page: Page, words: string): Locator {
  return page.getByRole("heading", { level: 2, name: words, exact: true });
}

function find(page: Page): Locator {
  return page.getByRole("button", { name: "Find a book" });
}

function field(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Find a book" });
}

function sort(page: Page): Locator {
  return page.getByRole("button", { name: /^Sort: / });
}

function order(page: Page, name: string): Locator {
  return page.getByRole("menuitemradio", { name });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" }).getByRole("link");
}

function tab(page: Page, name: string): Locator {
  return page
    .getByRole("tablist", { name: "Kinds of book" })
    .getByRole("tab", { name });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
  await expect(covers(page).first()).toBeVisible();
}

/** How far a touch may land from the middle of `button`, along each axis, and still press it. */
function touchedAcross(
  button: Locator,
): Promise<{ readonly width: number; readonly height: number }> {
  return button.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    const box = element.getBoundingClientRect();
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const reaches = (x: number, y: number): boolean =>
      element.contains(document.elementFromPoint(x, y));
    const reachOf = (dx: number, dy: number): number => {
      let reach = 0;
      while (
        reaches(middle.x + dx * (reach + 0.25), middle.y + dy * (reach + 0.25))
      ) {
        reach += 0.5;
      }
      return reach;
    };
    return {
      width: reachOf(1, 0) + reachOf(-1, 0),
      height: reachOf(0, 1) + reachOf(0, -1),
    };
  });
}

function end(box: Box): number {
  return box.x + box.width;
}

function foot(box: Box): number {
  return box.y + box.height;
}

test.describe("the count line on an iPhone", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");
  test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");
  test.use({ platform: "ios", viewport: IPHONE });

  test.describe("over a series of volumes only", () => {
    const shelf = new SectionShelf(VOLUMES_WITH_TWO_READ);
    test.use({ backend: shelf.backend() });

    test("says how many volumes there are and how many are read, in place of the search and sort row", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(count(page, "5 volumes")).toBeVisible();
      await expect(
        page.getByRole("main").getByText("2 read", { exact: true }),
      ).toBeVisible();
      await expect(field(page)).toHaveCount(0);
      await expect(page.getByText("Sort: In order")).toHaveCount(0);
      await expect(page.getByRole("tablist")).toHaveCount(0);
    });

    test("ends with round search and sort buttons, over the covers", async ({
      page,
    }) => {
      await openSeries(page);

      const [words, search, order, firstCover] = await Promise.all([
        boxOf(count(page, "5 volumes")),
        boxOf(find(page)),
        boxOf(sort(page)),
        boxOf(covers(page).first()),
      ]);

      expect(words.x).toBe(2 * PAGE_EDGE);
      expect(end(words)).toBeLessThan(search.x);
      expect(end(search)).toBeLessThan(order.x);
      expect(end(order)).toBe(IPHONE.width - PAGE_EDGE);
      expect([search.width, search.height]).toEqual([
        ROUND_BUTTON,
        ROUND_BUTTON,
      ]);
      expect([order.width, order.height]).toEqual([ROUND_BUTTON, ROUND_BUTTON]);
      expect(firstCover.y - foot(order)).toBeCloseTo(GAP_UNDER_LINE, 0);
      for (const button of [find(page), sort(page)]) {
        await expect(button).toHaveCSS(
          "background-color",
          await tokenColour(page, "--native-color-button-secondary"),
        );
      }
    });

    test("gives each button 44 points to touch", async ({ page }) => {
      await openSeries(page);

      for (const button of [find(page), sort(page)]) {
        const touched = await touchedAcross(button);

        expect(touched.width).toBeGreaterThanOrEqual(TOUCH_TARGET);
        expect(touched.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
      }
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations in the ${colorScheme} theme, with its search open`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openSeries(page);
        await find(page).tap();
        await expect(field(page)).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test.describe("its search", () => {
      test("opens under the count from the search button, ready to type", async ({
        page,
      }) => {
        await openSeries(page);

        await find(page).tap();

        await expect(field(page)).toBeFocused();
        await expect(find(page)).toHaveAttribute("aria-expanded", "true");
        const [line, search, firstCover] = await Promise.all([
          boxOf(sort(page)),
          boxOf(field(page)),
          boxOf(covers(page).first()),
        ]);
        expect(search.y).toBeGreaterThanOrEqual(foot(line));
        expect(foot(search)).toBeLessThanOrEqual(firstCover.y);
      });

      test("lists only the volumes that match, under the same count", async ({
        page,
      }) => {
        await openSeries(page);
        await find(page).tap();

        await field(page).fill("3");

        await expect(covers(page)).toHaveCount(1);
        await expect(count(page, "5 volumes")).toBeVisible();
      });

      for (const { way, close } of [
        {
          way: "Close the search",
          close: (page: Page) =>
            page.getByRole("button", { name: "Close the search" }).tap(),
        },
        {
          way: "the search button again",
          close: (page: Page) => find(page).tap(),
        },
        {
          way: "Escape",
          close: (page: Page) => page.keyboard.press("Escape"),
        },
      ]) {
        test(`closes from ${way}, with every volume listed again`, async ({
          page,
        }) => {
          await openSeries(page);
          await find(page).tap();
          await field(page).fill("3");
          await expect(covers(page)).toHaveCount(1);

          await close(page);

          await expect(field(page)).toHaveCount(0);
          await expect(covers(page)).toHaveCount(5);
          await expect(find(page)).toBeFocused();
          await expect(find(page)).toHaveAttribute("aria-expanded", "false");
        });
      }

      test("closes from the keyboard's own key once the field is empty, and stays open with words in it", async ({
        page,
      }) => {
        await openSeries(page);
        await find(page).tap();
        await field(page).fill("3");
        await page.keyboard.press("Enter");
        await expect(field(page)).toHaveValue("3");
        await field(page).fill("");

        await page.keyboard.press("Enter");

        await expect(field(page)).toHaveCount(0);
        await expect(count(page, "5 volumes")).toBeVisible();
      });

      test("closes from Clear the search when no volume matches", async ({
        page,
      }) => {
        await openSeries(page);
        await find(page).tap();
        await field(page).fill("zzz");
        await expect(covers(page)).toHaveCount(0);

        await page.getByRole("button", { name: "Clear the search" }).tap();

        await expect(field(page)).toHaveCount(0);
        await expect(covers(page)).toHaveCount(5);
        await expect(find(page)).toBeFocused();
      });

      test("shows what was typed on the phone's side once it is upright again", async ({
        page,
      }) => {
        await page.setViewportSize(IPHONE_ON_ITS_SIDE);
        await openSeries(page);
        await find(page).tap();
        await field(page).fill("3");
        await expect(covers(page)).toHaveCount(1);

        await page.setViewportSize(IPHONE);

        await expect(count(page, "5 volumes")).toBeVisible();
        await expect(field(page)).toHaveValue("3");
        await expect(covers(page)).toHaveCount(1);
      });

      test("keeps what was typed upright once it is on its side", async ({
        page,
      }) => {
        await openSeries(page);
        await find(page).tap();
        await field(page).fill("3");
        await expect(covers(page)).toHaveCount(1);

        await page.setViewportSize(IPHONE_ON_ITS_SIDE);

        await expect(count(page, "5 volumes")).toBeVisible();
        await expect(field(page)).toHaveValue("3");
        await expect(covers(page)).toHaveCount(1);
      });
    });

    test.describe("its sort menu", () => {
      const backSwipes = new BackSwipes();
      test.use({
        backend: { ...shelf.backend(), watchBackSwipes: backSwipes.watch },
      });
      test.beforeEach(() => {
        backSwipes.forget();
      });

      test("opens by touch with today's order ticked, and sorts by the other", async ({
        page,
      }) => {
        await openSeries(page);

        await sort(page).tap();

        await expect(page.getByRole("menuitemradio")).toHaveText([
          "In order",
          "Newest first",
        ]);
        await expect(order(page, "In order")).toBeChecked();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await order(page, "Newest first").tap();
        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect(covers(page).first()).toHaveAccessibleName(/Volume 5\b/u);
        await expect(sort(page)).toHaveAccessibleName("Sort: Newest first");
      });

      test("opens, moves and chooses from the keyboard", async ({ page }) => {
        await openSeries(page);
        await sort(page).focus();

        await page.keyboard.press("Enter");
        await expect(order(page, "In order")).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(order(page, "Newest first")).toBeFocused();
        await page.keyboard.press("Enter");

        await expect(page.getByRole("menu")).toHaveCount(0);
        await expect(sort(page)).toBeFocused();
        await expect(sort(page)).toHaveAccessibleName("Sort: Newest first");
      });

      for (const { way, close } of [
        {
          way: "a tap outside",
          close: (page: Page) =>
            page.touchscreen.tap(PAGE_EDGE, IPHONE.height / 2),
        },
        {
          way: "Escape",
          close: (page: Page) => page.keyboard.press("Escape"),
        },
        {
          way: "a swipe back from the edge",
          close: () =>
            backSwipes.send(
              { kind: "moved", progress: PAST_HALFWAY },
              { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
            ),
        },
      ]) {
        test(`closes from ${way}, staying on the series in the same order`, async ({
          page,
        }) => {
          await page.goto("/");
          await openSeries(page);
          await sort(page).tap();
          await expect(page.getByRole("menu")).toBeVisible();

          await close(page);

          await expect(page.getByRole("menu")).toHaveCount(0);
          await expect(page).toHaveURL(`/series/${SERIES_ID}`);
          await expect(sort(page)).toHaveAccessibleName("Sort: In order");
        });
      }
    });

    test.describe("at the largest text on the narrowest iPhone", () => {
      test.use({ viewport: NARROWEST_IPHONE });

      test("keeps the buttons clear of a short count and of the edges", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openSeries(page);

        const [words, read, search, order] = await Promise.all([
          boxOf(count(page, "5 volumes")),
          boxOf(page.getByRole("main").getByText("2 read", { exact: true })),
          boxOf(find(page)),
          boxOf(sort(page)),
        ]);

        for (const button of [search, order]) {
          expect(boxesOverlap(words, button)).toBe(false);
          expect(boxesOverlap(read, button)).toBe(false);
          expect(end(button)).toBeLessThanOrEqual(
            NARROWEST_IPHONE.width - PAGE_EDGE,
          );
        }
        expect(search.y).toBe(order.y);
        expect(end(words)).toBeLessThanOrEqual(
          NARROWEST_IPHONE.width - PAGE_EDGE,
        );
        expect(await sidewaysOverflow(page)).toEqual([]);
      });

      test("still opens its search and its sort menu", async ({ page }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openSeries(page);

        await sort(page).tap();
        await expect(order(page, "Newest first")).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Escape");
        await find(page).tap();

        await expect(field(page)).toBeFocused();
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    });

    test("keeps the buttons beside the count at the normal text on the narrowest iPhone", async ({
      page,
    }) => {
      await page.setViewportSize(NARROWEST_IPHONE);
      await openSeries(page);

      const [words, search] = await Promise.all([
        boxOf(count(page, "5 volumes")),
        boxOf(find(page)),
      ]);

      expect(end(words)).toBeLessThan(search.x);
      expect(search.y).toBeLessThan(foot(words));
    });
  });

  test.describe("over a series with a long count", () => {
    const shelf = new SectionShelf(VOLUMES_WITH_TWO_READ, [
      { first: 6, last: 120 },
    ]);
    test.use({ backend: shelf.backend(), viewport: NARROWEST_IPHONE });

    test("puts the buttons under the count once the largest text leaves them no room beside it", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);

      const [words, read, search, order] = await Promise.all([
        boxOf(count(page, "120 volumes")),
        boxOf(page.getByText("5 in the folder · 2 read", { exact: true })),
        boxOf(find(page)),
        boxOf(sort(page)),
      ]);

      expect(search.y).toBeGreaterThanOrEqual(foot(read));
      expect(order.y).toBe(search.y);
      for (const part of [words, read, order]) {
        expect(end(part)).toBeLessThanOrEqual(
          NARROWEST_IPHONE.width - PAGE_EDGE,
        );
      }
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });

  test.describe("over a series with volumes missing and chapters", () => {
    const shelf = new SectionShelf(
      [...VOLUMES_WITH_TWO_READ, ...chapters(60, 61)],
      [{ first: 6, last: 7 }],
    );
    test.use({ backend: shelf.backend() });

    test("counts the missing volumes with the rest, like the tab under it", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(count(page, "7 volumes")).toBeVisible();
      const inTheFolder = page.getByText("5 in the folder · 2 read", {
        exact: true,
      });
      await expect(inTheFolder).toBeVisible();
      await expect(tab(page, "Volumes")).toHaveText(/7/u);
      const [words, order, tabs] = await Promise.all([
        boxOf(inTheFolder),
        boxOf(sort(page)),
        boxOf(page.getByRole("tablist", { name: "Kinds of book" })),
      ]);
      const footOfLine = Math.max(foot(words), foot(order));
      expect(tabs.y - footOfLine).toBeCloseTo(GAP_UNDER_LINE, 0);
    });

    test("leaves the chapters their own count and choices", async ({
      page,
    }) => {
      await openSeries(page);
      await find(page).tap();
      await field(page).fill("3");

      await tab(page, "Chapters").tap();

      await expect(page.getByRole("list", { name: "Books" })).toBeVisible();
      await expect(count(page, "7 volumes")).toHaveCount(0);
      await expect(find(page)).toHaveCount(1);
      await expect(sort(page)).toHaveCount(1);
      await expect(page.getByRole("radio", { name: "Unread" })).toBeVisible();
      await tab(page, "Volumes").tap();
      await expect(covers(page)).toHaveCount(5);
      await expect(field(page)).toHaveCount(0);
    });
  });

  test.describe("once a book opened from the covers is left", () => {
    const shelf = new SectionShelf(
      volumes(...Array.from({ length: COVERS_COUNTED }, (_, at) => at + 1)),
    );
    test.use({
      backend: {
        ...shelf.backend(),
        openBook: (id) => ({
          ...readerBook(NOT_STARTED),
          id,
          series: SERIES_ID,
          seriesTitle: SERIES_TITLE,
        }),
      },
    });

    const everyCover = Array.from({ length: COVERS_COUNTED }, (_, at) => at);

    /** Where a cover comes among those of the volumes given by their place on the shelf. */
    function placeOf(index: number, listed: readonly number[]): RowPlace {
      return {
        hrefs: listed.map((at) => `/read/${shelf.idOf(at)}`),
        index,
        listed: COVER_LINKS,
      };
    }

    async function openCover(page: Page, cover: Locator) {
      const href = (await cover.getAttribute("href")) ?? "";
      const top = await cover.evaluate((link: HTMLElement) => {
        const { top: shownAt } = link.getBoundingClientRect();
        link.click();
        return shownAt;
      });
      await expect(page).toHaveURL(href);
      await waitForTheBook(page);
      return { href, top };
    }

    test("shows its cover where it was", async ({ page }) => {
      await servePages(page);
      await openSeries(page);
      const cover = page.locator(
        `main a[href='/read/${shelf.idOf(COVER_FAR_DOWN)}']`,
      );
      await scrollUntilShown(page, cover, placeOf(COVER_FAR_DOWN, everyCover));
      const book = await openCover(page, cover);

      await recordFrames(page, book, COVER_LINKS);
      await page.goBack();

      await expectEveryFrameWhereItWas(page, book);
    });

    test("shows what was found where it was, with the words still in the field", async ({
      page,
    }) => {
      await servePages(page);
      await openSeries(page);
      await find(page).tap();
      await field(page).fill("2");
      await expect(field(page)).toHaveValue("2");
      await expect(covers(page).first()).toHaveAccessibleName(/Volume 2\b/u);
      const found = everyCover.filter((at) => String(at + 1).includes("2"));
      const cover = covers(page).nth(4);
      await scrollUntilShown(page, cover, placeOf(4, found));
      const book = await openCover(page, cover);

      await recordFrames(page, book, COVER_LINKS);
      await page.goBack();

      await expectEveryFrameWhereItWas(page, book);
      await expect(field(page)).toHaveValue("2");
      await expect(covers(page).first()).toHaveAccessibleName(/Volume 2\b/u);
    });
  });
});

test.describe("the sort menu's button", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");
  test.use({
    platform: "ios",
    viewport: IPHONE,
    backend: new SectionShelf(VOLUMES_WITH_TWO_READ).backend(),
  });

  test("follows the search button for a keyboard", async ({ page }) => {
    await openSeries(page);
    await tabTo(page, find(page));

    await page.keyboard.press("Tab");

    await expect(sort(page)).toBeFocused();
  });
});
