import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
  tokenColour,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_TITLE,
  markStripSeen,
  openLongStrip,
  READER_MORE,
  readerBackend,
  servePages,
  tallStripBackend,
  waitForTheBook,
} from "./reader-book.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import type { WireBook } from "./series-shelf.ts";

const MARK_WIDTH = 4;
const MARK_LENGTH = 72;
const FROM_THE_EDGE = 2;
const RESTS_WITHIN_MS = 3000;
const STEP_PX = 40;
const STEPS = 6;
const SMALL_PHONE = { width: 320, height: 640 };
const LONG_LIST = 40;
const SHORT_LIST = 2;
const READER_LOOK = "omnileaf.readerSettings.all";

function books(count: number): readonly WireBook[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `0190a3e4-0000-8000-8000-0000000001${index.toString(16).padStart(2, "0")}`,
    position: index + 1,
    title: `${BOOK_SERIES_TITLE} v${String(index + 1).padStart(2, "0")}`,
    ownTitle: null,
    addedAtMs: 0,
    reading: { state: "notStarted" },
    pageCount: 30,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: null,
    cover: null,
  }));
}

function readerWith(count: number): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND),
    seriesBooks: () => ({ books: [...books(count)], next: null }),
  };
}

interface Mark {
  readonly opacity: number;
  readonly from: number;
  readonly to: number;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly colour: string;
  readonly takesTouches: boolean;
}

/** Reads the mark from the styles it is drawn with, as a picture of one frame cannot tell a faint mark from the page under it. */
function markOf(list: Locator): Promise<Mark> {
  return list.evaluate((element) => {
    const style = getComputedStyle(element, "::after");
    const height = Number.parseFloat(style.height);
    const box = document.createElement("div");
    box.style.cssText = `position:fixed;block-size:${String(height)}px`;
    const shown = document.createElement("div");
    shown.style.position = "absolute";
    shown.style.inset =
      /^inset\((.*) round [^)]*\)$/u.exec(style.clipPath)?.[1] ?? "0";
    box.append(shown);
    document.body.append(box);
    const { top, bottom } = getComputedStyle(shown);
    const from = Number.parseFloat(top);
    const to = height - Number.parseFloat(bottom);
    box.remove();
    return {
      opacity: style.content === "none" ? 0 : Number.parseFloat(style.opacity),
      from,
      to,
      top: Number.parseFloat(style.top),
      left: Number.parseFloat(style.left),
      width: Number.parseFloat(style.width),
      colour: style.backgroundColor,
      takesTouches: style.pointerEvents !== "none",
    };
  });
}

function scrollersWithAMark(page: Page): Promise<(string | null)[]> {
  return page
    .locator("main")
    .evaluate((main: Element) =>
      [main, ...main.querySelectorAll("*")]
        .filter(
          (each) =>
            each.scrollHeight > each.clientHeight &&
            /auto|scroll/u.test(getComputedStyle(each).overflowY) &&
            getComputedStyle(each).scrollTimelineName !== "none",
        )
        .map((each) => each.getAttribute("class")),
    );
}

/** Counts what the mark runs on, which keeps running on a list whose mark is only hidden. */
function followedByTheMark(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(({ timeline }) => timeline !== document.timeline).length,
  );
}

async function shows(list: Locator): Promise<boolean> {
  return (await markOf(list)).opacity > 0;
}

async function move(list: Locator, by = STEP_PX): Promise<void> {
  for (let step = 0; step < STEPS; step += 1) {
    await list.evaluate((element, px) => {
      element.scrollBy(0, px);
    }, by);
    await framesPassed(list.page());
  }
}

async function rests(list: Locator): Promise<void> {
  await expect
    .poll(() => shows(list), { timeout: RESTS_WITHIN_MS })
    .toBe(false);
}

async function openReader(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function openSheet(
  page: Page,
  opener: Locator,
  sheet: Locator,
): Promise<Locator> {
  await openReader(page);
  await opener.click();
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return scrollerIn(sheet);
}

function openJumpList(page: Page): Promise<Locator> {
  return openSheet(
    page,
    page
      .locator("main > header")
      .getByRole("button", { name: "Jump to a book" }),
    page.getByRole("dialog", { name: "Jump to a book" }),
  );
}

/** The scroller is told by what it does, so moving it to another element of the sheet breaks no test. */
async function scrollerIn(place: Locator): Promise<Locator> {
  const mark = "data-found-scroller";
  await place.evaluate((element, name) => {
    const scroller = [element, ...element.querySelectorAll("*")].findLast(
      (each) => /auto|scroll/u.test(getComputedStyle(each).overflowY),
    );
    scroller?.setAttribute(name, "");
  }, mark);
  return place.page().locator(`[${mark}]`);
}

test.describe(
  "Android's mark of where a moving list is",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's look");
    });

    test.describe("over a long list", () => {
      test.use({ backend: readerWith(LONG_LIST) });

      for (const textScale of [1, LARGEST_TEXT_SCALE]) {
        test(`shows while the list moves and goes once it rests, at ${String(textScale * 100)}% text`, async ({
          page,
        }) => {
          await setTextScale(page, textScale);
          const list = await openJumpList(page);
          await rests(list);

          await move(list);
          expect(await shows(list)).toBe(true);
          await rests(list);
        });
      }

      test("follows the list from its top to its end", async ({ page }) => {
        const list = await openJumpList(page);
        const { height } = await boxOf(list);

        await list.evaluate((element) => {
          element.scrollTop = 1;
        });
        await framesPassed(page);
        const first = await markOf(list);
        await list.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await framesPassed(page);
        const last = await markOf(list);

        expect(first.from).toBeCloseTo(0, 0);
        expect(first.to - first.from).toBeCloseTo(MARK_LENGTH, 0);
        expect(last.to).toBeCloseTo(height, 0);
        expect(last.to - last.from).toBeCloseTo(MARK_LENGTH, 0);
      });

      for (const theme of ["light", "dark"] as const) {
        test(`stands thin at the end edge in the colour for the reader's dark sheets and takes no room and no touch, ${theme}`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme: theme });
          const list = await openJumpList(page);
          await move(list);

          const mark = await markOf(list);
          const place = await boxOf(list);
          const sheet = await boxOf(
            page.getByRole("dialog", { name: "Jump to a book" }),
          );
          expect(mark.width).toBe(MARK_WIDTH);
          expect(sheet.x + mark.left + mark.width).toBeCloseTo(
            place.x + place.width - FROM_THE_EDGE,
            0,
          );
          expect(mark.colour).toBe(
            await tokenColour(
              page,
              "--native-color-on-control-disabled",
              "dark",
            ),
          );
          expect(mark.takesTouches).toBe(false);
          expect(
            await list.evaluate((element) => [
              element.clientWidth - element.getBoundingClientRect().width,
              element.scrollWidth - element.clientWidth,
            ]),
          ).toEqual([0, 0]);
        });
      }

      test("stands at the left edge where text runs right to left", async ({
        page,
      }) => {
        const list = await openJumpList(page);
        await page.evaluate(() => {
          document.documentElement.dir = "rtl";
        });
        await move(list);

        expect((await markOf(list)).left).toBeCloseTo(FROM_THE_EDGE, 0);
      });

      test("goes at once where motion is reduced", async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        const list = await openJumpList(page);
        await move(list);

        expect(await shows(list)).toBe(true);
        expect(
          await list.evaluate((element) => {
            const { transitionProperty } = getComputedStyle(element, "::after");
            return transitionProperty.split(", ").includes("opacity");
          }),
        ).toBe(false);
        await rests(list);
      });

      for (const [what, opener] of [
        ["Reading settings", "Reading settings"],
        ["the reader's More", READER_MORE],
      ] as const) {
        test(`shows over ${what} on a small phone with large text, which still closes`, async ({
          page,
        }) => {
          await page.setViewportSize(SMALL_PHONE);
          await setTextScale(page, LARGEST_TEXT_SCALE);
          const sheet = page.getByRole("dialog");
          const list = await openSheet(
            page,
            page.getByRole("button", { name: opener }).first(),
            sheet,
          );
          await rests(list);
          await move(list);
          expect(await shows(list)).toBe(true);
          await rests(list);

          await page.keyboard.press("Escape");
          await expect(sheet).toHaveCount(0);
        });
      }
    });

    test.describe("over a list that fits", () => {
      test.use({ backend: readerWith(SHORT_LIST) });

      test("shows nothing", async ({ page }) => {
        const list = await openJumpList(page);
        await move(list);

        expect(await shows(list)).toBe(false);
      });
    });

    for (const theme of ["light", "dark"] as const) {
      test(`shows over a page of Settings, ${theme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize(SMALL_PHONE);
        await page.goto("/settings/reading");
        const main = page.locator("main");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await move(main);

        const mark = await markOf(main);
        expect(mark.opacity).toBeGreaterThan(0);
        expect(mark.colour).toBe(
          await tokenColour(page, "--native-color-on-control-disabled", theme),
        );
        await rests(main);
      });
    }

    test("starts under the bar a page keeps at its top", async ({ page }) => {
      await page.goto("/settings/reading");
      const main = page.locator("main");
      const bar = await boxOf(main.locator("[data-title-bar]"));
      await main.evaluate((element) => {
        element.scrollTop = 1;
      });
      await framesPassed(page);

      const mark = await markOf(main);
      expect(mark.opacity).toBeGreaterThan(0);
      expect(mark.top).toBeCloseTo(bar.y + bar.height, 0);
    });

    test.describe("over the Library", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: pagedSeries(() => sampleSeries(600)),
          librarySeriesCount: () => 600,
        },
      });

      test("leaves the edge to the fast scroller", async ({ page }) => {
        await page.goto("/");
        await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
        const main = page.locator("main");
        await move(main);

        expect(await shows(main)).toBe(false);
      });
    });

    test.describe("in a book of pages", () => {
      test.use({ backend: readerBackend(DEFAULT_BACKEND) });

      test("shows over no page of it", async ({ page }) => {
        await markStripSeen(page, {
          [READER_LOOK]: JSON.stringify({ fit: "original" }),
        });
        await openReader(page);
        await expect(page.locator("[data-shown-page]")).toHaveCSS(
          "overflow-y",
          "auto",
        );

        expect(await scrollersWithAMark(page)).toEqual([]);
        expect(await followedByTheMark(page)).toBe(0);
      });
    });

    test.describe("in a strip", () => {
      test.use({ backend: tallStripBackend(readerBackend(DEFAULT_BACKEND)) });

      test("shows over no page of it", async ({ page }) => {
        await openLongStrip(page);

        expect(await scrollersWithAMark(page)).toEqual([]);
        expect(await followedByTheMark(page)).toBe(0);
      });
    });
  },
);

test("draws no mark of ours on another platform", async ({
  page,
  platform,
}) => {
  test.skip(platform === "android", "Android draws one");
  await page.goto("/settings/reading");
  const main = page.locator("main");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  expect(
    await main.evaluate(
      (element) => getComputedStyle(element, "::after").content,
    ),
  ).toBe("none");
});
