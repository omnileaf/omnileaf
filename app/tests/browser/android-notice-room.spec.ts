import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  MissingFolder,
  SeriesDetails,
  StorageUse,
} from "../../src/lib/ipc/bindings.ts";
import { refused } from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  appPageShown,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  FAKE_APP_VERSION,
  framesPassed,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  freshSampleLibraryOn,
  serveSampleArt,
  settleOnceAnswered,
} from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { devToolsFinger } from "./touch-finger.ts";

const GAP = 16;
const ROW_GAP = 16;
const ROUNDING = 0.5;
const GIGABYTE = 1_000_000_000;
const NOTICE_WAIT_MS = 15_000;
const PAST_THE_END = 1_000_000;
/** Long enough for a room under the bar to close, which takes 300 ms. */
const PICKING_FRAMES = 60;
const PSEUDO = "en-XA";
const SCREENS = [
  { width: 320, height: 640 },
  { width: 412, height: 892 },
] as const;
const [NARROW, COMMON] = SCREENS;
const TEXT_SIZES = [1, LARGEST_TEXT_SCALE] as const;
const LANGUAGES = ["en", PSEUDO] as const;
const LOW: StorageUse = {
  omnileafBytes: 1.44 * GIGABYTE,
  cachedPagesBytes: 1.2 * GIGABYTE,
  coversBytes: 0.21 * GIGABYTE,
  freeBytes: 1.1 * GIGABYTE,
  totalBytes: 128 * GIGABYTE,
  isLow: true,
};
const PLENTY: StorageUse = {
  ...LOW,
  freeBytes: 64 * GIGABYTE,
  isLow: false,
};
const SERIES_PAGE = `/series/${SERIES_ID}`;
const PAGES = [
  { name: "Settings", path: "/settings" },
  { name: "Backups", path: "/settings/backups" },
  { name: "the folder list", path: "/settings/library/folders" },
] as const;

const shelf = new FakeShelf(
  Array.from({ length: 40 }, () => ({ state: "notStarted" })),
);
const sample = freshSampleLibraryOn("android", { backups: "recent" });
const library = sampleSeries(30);

let storageAnswer: Promise<StorageUse> = Promise.resolve(LOW);
let lowSpace = Promise.withResolvers<StorageUse>();

test.use({
  backend: {
    ...sample.backend,
    checkStorage: () => storageAnswer,
  },
});

const EVERY_SIZE = [
  { screen: { width: 360, height: 640 }, scale: 1 },
  { screen: COMMON, scale: 1 },
  { screen: NARROW, scale: LARGEST_TEXT_SCALE },
] as const;

const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;
const TAGS = Array.from(
  { length: 24 },
  (_, index) => `Sample tag ${String(index + 1)}`,
);
const LONG_SERIES = {
  ...DEFAULT_BACKEND,
  ...shelf.backend(),
  checkStorage: () => storageAnswer,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: TAGS.map((tag) => ({ tag, holding: 1 })),
    suggestedTags: [],
  }),
};
const REFUSING_SERIES = {
  ...LONG_SERIES,
  markBooksUndoable: refused,
  keepsDetailEdits: () => true,
  seriesDetails: () => DETAILS,
  editSeriesDetailsUndoable: refused,
};
const MARK_FAILED = "Couldn’t mark those books. Try again.";
const SAVE_FAILED = "Couldn’t save the details. Try again.";
const LOW_SPACE = "Almost out of space";
const ONE_LINE_PX = 60;
const GESTURE_BAR_PX = 24;
const NAVIGATION_BUTTONS_PX = 48;
const CATEGORIES = Array.from({ length: 16 }, (_, index) => ({
  id: `category-${String(index + 1)}`,
  name: `Sample category ${String(index + 1)}`,
})) as LibraryCategory[];
const SHARE = { server: "nas", name: "nas/shelf" };

function missingFolder(number: number): MissingFolder {
  return {
    folder: {
      id: `5a4d1e00-0000-4000-8002-${String(number).padStart(12, "0")}`,
      kind: "linked",
      name: `Sample folder ${String(number)}`,
      location: "nas › shelf",
      isAvailable: false,
    },
    problem: { kind: "shareUnreachable", share: SHARE },
    hiddenSeries: 4,
    isShownAnyway: false,
  } as MissingFolder;
}

const FULL_LIBRARY = {
  ...DEFAULT_BACKEND,
  checkStorage: () => storageAnswer,
  librarySeries: () => ({ series: library, next: null }),
  librarySeriesCount: () => library.length,
  libraryCategories: () => CATEGORIES,
  categorySeriesCount: () => 1,
  libraryTags: () => TAGS.map((name) => ({ name, seriesCount: 1 })),
} satisfies FakeBackend;
function libraryOf(count: number): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    checkStorage: () => storageAnswer,
    librarySeries: () => ({ series: library.slice(0, count), next: null }),
    librarySeriesCount: () => count,
  };
}

const FOLDERS_AWAY = {
  ...FULL_LIBRARY,
  missingLibraryFolders: () =>
    Array.from({ length: 8 }, (_, index) => missingFolder(index + 1)),
  libraryHiddenSeriesCount: () => 32,
} satisfies FakeBackend;
const FOLDER_AWAY = {
  ...FULL_LIBRARY,
  missingLibraryFolders: () => [missingFolder(1)],
  libraryHiddenSeriesCount: () => 4,
} satisfies FakeBackend;
const JUST_UPDATED = {
  ...FULL_LIBRARY,
  whatsNewNotice: () => ({
    kind: "show",
    notes: {
      version: FAKE_APP_VERSION,
      entries: Array.from({ length: 5 }, (_, index) => ({
        kind: "feat",
        summary: `Sample change ${String(index + 1)} says at some length what is new here, so that the notes run on past the end of a small phone's sheet and have to be scrolled`,
      })),
    },
  }),
} satisfies FakeBackend;

function notice(page: Page): Locator {
  return page.locator("[data-sonner-toast] > div");
}

async function noticeAtRest(page: Page): Promise<Locator> {
  const card = notice(page);
  await expect(card).toBeVisible({ timeout: NOTICE_WAIT_MS });
  await settle(card.locator(".."));
  return card;
}

/** Leaves out what only a screen reader reads and the bar docked while picking, so the lowest box left is the last thing a reader sees in the page. */
function lastRowBottom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    const isShown = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      return (
        box.width > 1 &&
        box.height > 1 &&
        element.closest("[aria-hidden=true], [data-picking-bar]") === null
      );
    };
    const hasWords = (element: Element): boolean =>
      [...element.childNodes].some(
        (node) =>
          node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== "",
      );
    return Math.max(
      ...[...(main?.querySelectorAll("*") ?? [])]
        .filter(
          (element) =>
            isShown(element) &&
            (element.matches("a[href], button, [role=switch], [role=radio]") ||
              hasWords(element)),
        )
        .map((element) => element.getBoundingClientRect().bottom),
    );
  });
}

function scrollMain(page: Page, top: number): Promise<number> {
  return page.evaluate((to) => {
    const main = document.querySelector("main");
    main?.scrollTo({ top: to });
    return main?.scrollTop ?? -1;
  }, top);
}

function scrolledTo(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelector("main")?.scrollTop ?? -1);
}

async function gapAtTheEnd(page: Page, card: Locator): Promise<number> {
  await scrollMain(page, PAST_THE_END);
  await framesPassed(page);
  return (await boxOf(card)).y - (await lastRowBottom(page));
}

function scrollRange(page: Page): Promise<number> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    return main === null ? -1 : main.scrollHeight - main.clientHeight;
  });
}

function watchScrolls(page: Page): Promise<void> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    main?.addEventListener("scroll", () => {
      const places = document.documentElement.dataset;
      places.scrolls = `${places.scrolls ?? ""}${String(main.scrollTop)} `;
    });
  });
}

function scrollsSeen(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    (document.documentElement.dataset.scrolls ?? "")
      .split(" ")
      .filter((place) => place !== "")
      .map(Number),
  );
}

/** How far the bar docked while picking is lifted off its way in from below, in every frame as it was laid out from the first that drew it, on the browser's own frames since a long press holds the page's clock. The page's end leaves out what a bar still below the screen adds to it. */
function liftsOfThePickingBar(
  page: Page,
  { scrollsToTheEnd }: { readonly scrollsToTheEnd: boolean },
): Promise<number[]> {
  return page.evaluate(
    ({ frames, scrolls }) => {
      const nextFrame = window.requestAnimationFrame.bind(window);
      const barNow = () => document.querySelector("main [data-picking-bar]");
      const stillToRise = (bar: Element): number => {
        const [, down = "0"] = getComputedStyle(bar).translate.split(" ");
        return (
          (Number.parseFloat(down) / 100) * bar.getBoundingClientRect().height
        );
      };
      return new Promise<number[]>((resolve) => {
        const lifts: number[] = [];
        const laidOut = new MessageChannel();
        let drawn: Element | null = null;
        const follow = (): void => {
          const bar = barNow();
          drawn = bar;
          const main = document.querySelector("main");
          if (scrolls && bar !== null && main !== null) {
            main.scrollTop = Math.floor(
              main.scrollHeight - main.clientHeight - stillToRise(bar),
            );
          }
          laidOut.port2.postMessage(undefined);
        };
        laidOut.port1.onmessage = (): void => {
          if (drawn !== null) {
            const { bottom } = drawn.getBoundingClientRect();
            lifts.push(window.innerHeight - bottom + stillToRise(drawn));
          }
          if (lifts.length < frames) {
            nextFrame(follow);
          } else {
            resolve(lifts);
          }
        };
        nextFrame(follow);
      });
    },
    { frames: PICKING_FRAMES, scrolls: scrollsToTheEnd },
  );
}

async function chooseInSeriesMenu(page: Page, item: string): Promise<void> {
  await page
    .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
}

async function markEveryBookRead(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: `Mark ${SERIES_TITLE} read`, exact: true })
    .click();
}

/** Keeps a notice that goes by itself up for as long as the app lets a reader choose. */
async function keepNoticesUpLonger(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.undo",
      JSON.stringify({
        isOffered: true,
        windowSeconds: 30,
        holdsWhileHoveredOrFocused: true,
      }),
    );
  });
}

async function giveTheScreenABottomInset(
  page: Page,
  px: number,
): Promise<void> {
  await page.evaluate((inset) => {
    document.documentElement.style.setProperty(
      "--system-inset-bottom",
      `${String(inset)}px`,
    );
  }, px);
}

async function gapAtTheEndOfItsList(
  card: Locator,
  last: Locator,
): Promise<number> {
  await last.evaluate((row) => {
    const scrolls = (element: Element): boolean =>
      /auto|scroll/u.test(getComputedStyle(element).overflowY);
    let scroller = row.parentElement;
    while (scroller !== null && !scrolls(scroller)) {
      scroller = scroller.parentElement;
    }
    scroller?.scrollTo({ top: scroller.scrollHeight });
  });
  const row = await boxOf(last);
  return (await boxOf(card)).y - (row.y + row.height);
}

async function open(
  page: Page,
  path: string,
  {
    screen = COMMON,
    scale = 1,
    language = "en",
  }: {
    screen?: { readonly width: number; readonly height: number };
    scale?: number;
    language?: string;
  } = {},
): Promise<void> {
  await page.setViewportSize(screen);
  await page.addInitScript((chosen) => {
    localStorage.setItem("omnileaf.language", chosen);
  }, language);
  await setTextScale(page, scale);
  await page.goto(path);
  await appPageShown(page);
}

function clearsTheLastRow(name: string, path: string): void {
  for (const screen of SCREENS) {
    for (const scale of TEXT_SIZES) {
      for (const language of LANGUAGES) {
        test(`lets the last row of ${name} clear a failure at ${String(screen.width)}x${String(screen.height)}, text at ${String(scale * 100)}%, in ${language}`, async ({
          page,
        }) => {
          await open(page, path, { screen, scale, language });
          const card = await noticeAtRest(page);

          await expect
            .poll(() => gapAtTheEnd(page, card))
            .toBeGreaterThanOrEqual(GAP - ROUNDING);
        });
      }
    }
  }
}

test.describe(
  "room for an Android phone's notice at the end of a page",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
      storageAnswer = Promise.resolve(LOW);
      sample.startAfresh();
      await serveSampleArt(page);
    });

    for (const { name, path } of PAGES) {
      clearsTheLastRow(name, path);
    }

    test.describe("on a long series page", () => {
      test.use({ backend: LONG_SERIES });

      clearsTheLastRow("the page", SERIES_PAGE);

      test("counts the navigation bar once: a long page ends 16px above the notice", async ({
        page,
      }) => {
        await open(page, SERIES_PAGE);
        const card = await noticeAtRest(page);

        await expect.poll(() => gapAtTheEnd(page, card)).toBeCloseTo(GAP, 0);
      });

      test("counts the gesture bar once: a long page ends 16px above the notice", async ({
        page,
      }) => {
        await open(page, SERIES_PAGE);
        await giveTheScreenABottomInset(page, GESTURE_BAR_PX);
        const card = await noticeAtRest(page);

        await expect.poll(() => gapAtTheEnd(page, card)).toBeCloseTo(GAP, 0);
      });

      test("leaves a page in the middle where it is as a notice comes and goes", async ({
        page,
      }) => {
        const answer = Promise.withResolvers<StorageUse>();
        storageAnswer = answer.promise;
        await open(page, SERIES_PAGE, { screen: NARROW });
        const place = await scrollMain(page, 400);
        await watchScrolls(page);
        await framesPassed(page);
        const row = page.getByRole("main").getByRole("listitem").nth(1);
        const before = await boxOf(row);

        answer.resolve(LOW);
        const card = await noticeAtRest(page);
        await card.getByRole("button", { name: "Dismiss" }).click();
        await expect(card).toHaveCount(0);
        await expect(page.locator("[data-notice-room]")).toHaveCSS(
          "height",
          "0px",
        );

        expect(await scrolledTo(page)).toBe(place);
        expect(new Set([...(await scrollsSeen(page)), place]).size).toBe(1);
        expect(await boxOf(row)).toEqual(before);
      });

      for (const { name, reducedMotion, settles } of [
        {
          name: "smoothly",
          reducedMotion: "no-preference",
          settles: (steps: number) => steps > 2,
        },
        {
          name: "at once with reduced motion",
          reducedMotion: "reduce",
          settles: (steps: number) => steps === 1,
        },
      ] as const) {
        test(`settles a page scrolled into the room back ${name} when the notice leaves`, async ({
          page,
        }) => {
          await page.emulateMedia({ reducedMotion });
          await open(page, SERIES_PAGE);
          const card = await noticeAtRest(page);
          await expect.poll(() => gapAtTheEnd(page, card)).toBeCloseTo(GAP, 0);
          const inTheRoom = await scrolledTo(page);
          await watchScrolls(page);

          await card.getByRole("button", { name: "Dismiss" }).click();

          await expect(card).toHaveCount(0);
          await expect(page.locator("[data-notice-room]")).toHaveCSS(
            "height",
            "0px",
          );
          await framesPassed(page);
          const places = await scrollsSeen(page);
          expect(places.at(-1)).toBeLessThan(inTheRoom);
          expect(places.at(-1)).toBeGreaterThan(
            inTheRoom - viewportOf(page).height / 2,
          );
          expect(places).toEqual(places.toSorted((one, other) => other - one));
          expect(settles(new Set(places).size)).toBe(true);
        });
      }
    });

    for (const { name, path, backend } of [
      { name: "a Library of one row", path: "/", backend: libraryOf(2) },
      { name: "an empty Library", path: "/", backend: libraryOf(0) },
      { name: "an empty History", path: "/history", backend: libraryOf(0) },
      { name: "Browse", path: "/browse", backend: libraryOf(0) },
      {
        name: "18+ content",
        path: "/settings/library/adult-content",
        backend: libraryOf(0),
      },
    ] as const) {
      test.describe(`on ${name}`, () => {
        test.use({ backend });

        for (const { screen, scale } of EVERY_SIZE) {
          test(`only scrolls further for a notice that covers some of the page at ${String(screen.width)}x${String(screen.height)}, text at ${String(scale * 100)}%`, async ({
            page,
          }) => {
            const answer = Promise.withResolvers<StorageUse>();
            storageAnswer = answer.promise;
            await open(page, path, { screen, scale });
            await settle(page.locator("body"));
            const before = await scrollRange(page);
            const contentEnd = await lastRowBottom(page);

            answer.resolve(LOW);
            const card = await noticeAtRest(page);
            if (before === 0 && contentEnd <= (await boxOf(card)).y) {
              expect(await scrollRange(page)).toBe(0);
            } else {
              await expect
                .poll(() => gapAtTheEnd(page, card))
                .toBeGreaterThanOrEqual(GAP - ROUNDING);
            }

            await card.getByRole("button", { name: "Dismiss" }).click();
            await expect(card).toHaveCount(0);
            await expect.poll(() => scrollRange(page)).toBe(before);
          });
        }
      });
    }

    test("scrolls the last row clear of the notice when it takes the focus", async ({
      page,
    }) => {
      await open(page, "/settings", { screen: NARROW });
      const card = await noticeAtRest(page);
      const last = page.getByRole("main").getByRole("link").last();

      await last.focus();

      await expect
        .poll(async () => {
          const row = await boxOf(last);
          return (await boxOf(card)).y - (row.y + row.height);
        })
        .toBeGreaterThanOrEqual(GAP - ROUNDING);
    });

    test("has no accessibility violations at the end of Settings under a notice", async ({
      page,
    }) => {
      await open(page, "/settings");
      const card = await noticeAtRest(page);
      await gapAtTheEnd(page, card);

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test.describe("after a change the core refuses", () => {
      test.use({ backend: REFUSING_SERIES });

      test.beforeEach(async ({ page }) => {
        storageAnswer = Promise.resolve(PLENTY);
        await keepNoticesUpLonger(page);
      });

      async function oneLineNotice(page: Page, words: string) {
        const card = notice(page).filter({ hasText: words });
        await expect(card).toBeVisible();
        await settle(card.locator(".."));
        expect((await boxOf(card)).height).toBeLessThan(ONE_LINE_PX);
        return card;
      }

      for (const { next, words, isStorageHeld, queue } of [
        {
          next: "another of one line",
          words: MARK_FAILED,
          isStorageHeld: false,
          queue: markEveryBookRead,
        },
        {
          next: "a taller one with an action",
          words: LOW_SPACE,
          isStorageHeld: true,
          queue: () => {
            lowSpace.resolve(LOW);
            return Promise.resolve();
          },
        },
      ] as const) {
        test(`leaves a page at its end where it is as ${next} replaces a one-line notice`, async ({
          page,
        }) => {
          lowSpace = Promise.withResolvers<StorageUse>();
          storageAnswer = isStorageHeld
            ? lowSpace.promise
            : Promise.resolve(PLENTY);
          await open(page, SERIES_PAGE);
          await markEveryBookRead(page);
          const card = await oneLineNotice(page, MARK_FAILED);
          await queue(page);
          await settleOnceAnswered(page);
          await expect.poll(() => gapAtTheEnd(page, card)).toBeCloseTo(GAP, 0);
          const place = await scrolledTo(page);
          await watchScrolls(page);
          const leaving = await card.elementHandle();

          await card.getByRole("button", { name: "Dismiss" }).click();

          await leaving.waitForElementState("hidden");
          await noticeAtRest(page);
          await expect(notice(page)).toContainText(words);
          await framesPassed(page);
          expect(new Set([...(await scrollsSeen(page)), place]).size).toBe(1);
          await expect
            .poll(() => gapAtTheEnd(page, notice(page)))
            .toBeCloseTo(GAP, 0);
        });
      }

      test("lets a sheet's last row clear a one-line notice that was at rest before it opened", async ({
        page,
      }) => {
        await open(page, SERIES_PAGE);
        await markEveryBookRead(page);
        const card = await oneLineNotice(page, MARK_FAILED);

        await chooseInSeriesMenu(page, "Categories and tags…");
        const sheet = page.getByRole("dialog", { name: "Categories and tags" });
        await expect(sheet).toBeVisible();
        await settle(sheet);

        const last = sheet.getByRole("button", { name: /Sample tag/ }).last();
        await expect
          .poll(() => gapAtTheEndOfItsList(card, last))
          .toBeGreaterThanOrEqual(GAP - ROUNDING);
      });

      test("keeps the room as a notice goes from Edit details back to a page with the navigation bar, over 48px of system buttons", async ({
        page,
      }) => {
        await open(page, SERIES_PAGE);
        await giveTheScreenABottomInset(page, NAVIGATION_BUTTONS_PX);
        await chooseInSeriesMenu(page, "Edit details…");
        await page.getByRole("textbox", { name: "Title" }).fill("Sample title");
        await page.getByRole("button", { name: "Save" }).click();
        const card = await oneLineNotice(page, SAVE_FAILED);

        await page.goBack();
        await page.getByRole("button", { name: "Discard" }).click();
        await expect(page).toHaveURL(SERIES_PAGE);
        await appPageShown(page);

        await expect.poll(() => gapAtTheEnd(page, card)).toBeCloseTo(GAP, 0);
      });
    });

    for (const { name, backend, show, last } of [
      {
        name: "Categories",
        backend: FULL_LIBRARY,
        show: async (page: Page) => {
          await open(page, "/", { screen: NARROW });
          await page.getByRole("button", { name: "Every category" }).click();
        },
        last: (sheet: Locator) => sheet.getByRole("radio").last(),
      },
      {
        name: "Sort and filter",
        backend: FULL_LIBRARY,
        show: async (page: Page) => {
          await open(page, "/", { screen: NARROW });
          await page.getByRole("button", { name: /^Sort and filter/ }).click();
        },
        last: (sheet: Locator) =>
          sheet
            .locator("[data-sheet-body]")
            .locator("button, [role=switch], [role=radio], p")
            .last(),
      },
      {
        name: "Needs attention",
        backend: FOLDERS_AWAY,
        show: async (page: Page) => {
          await open(page, "/", { screen: NARROW });
          await page.getByRole("button", { name: /need.*attention/i }).click();
        },
        last: (sheet: Locator) => sheet.getByRole("listitem").last(),
      },
      {
        name: "Categories and tags",
        backend: LONG_SERIES,
        show: async (page: Page) => {
          await open(page, SERIES_PAGE, { screen: NARROW });
          await noticeAtRest(page);
          await chooseInSeriesMenu(page, "Categories and tags…");
        },
        last: (sheet: Locator) =>
          sheet.getByRole("button", { name: /Sample tag/ }).last(),
      },
      {
        name: `What’s new in ${FAKE_APP_VERSION}`,
        backend: JUST_UPDATED,
        show: (page: Page) => open(page, "/", { screen: NARROW }),
        last: (sheet: Locator) => sheet.getByRole("listitem").last(),
      },
      {
        name: "Choose Sample folder 1 again",
        backend: FOLDER_AWAY,
        show: async (page: Page) => {
          const answer = Promise.withResolvers<StorageUse>();
          storageAnswer = answer.promise;
          await open(page, "/", { screen: NARROW });
          await page.getByRole("button", { name: "Choose it again" }).click();
          answer.resolve(LOW);
        },
        last: (sheet: Locator) => sheet.getByRole("listitem").last(),
      },
      {
        name: "The library opens on",
        backend: FULL_LIBRARY,
        show: async (page: Page) => {
          await open(page, "/settings/library/tabs", { screen: NARROW });
          await page
            .getByRole("button", { name: /^The library opens on/ })
            .click();
        },
        last: (sheet: Locator) => sheet.getByRole("radio").last(),
      },
    ] as const) {
      test.describe(`in ${name}`, () => {
        test.use({ backend });

        test("lets the last row of the list clear a notice", async ({
          page,
        }) => {
          await show(page);
          const sheet = page.getByRole("dialog", { name });
          await expect(sheet).toBeVisible();
          await settle(sheet);
          const card = await noticeAtRest(page);

          await expect
            .poll(() => gapAtTheEndOfItsList(card, last(sheet)))
            .toBeGreaterThanOrEqual(GAP - ROUNDING);
        });
      });
    }

    test.describe("in Choose again, short enough to need no scrolling", () => {
      test.use({ backend: FOLDER_AWAY });

      test("lets a finger scroll the steps the notice covers", async ({
        page,
      }) => {
        await open(page, "/");
        await noticeAtRest(page);
        await page.getByRole("button", { name: "Choose it again" }).click();
        const sheet = page.getByRole("dialog", {
          name: "Choose Sample folder 1 again",
        });
        await expect(sheet).toBeVisible();
        await settle(sheet);
        const steps = sheet.getByRole("region");
        const box = await boxOf(steps);
        const finger = await devToolsFinger(
          page,
          { x: box.x + box.width / 2, y: box.y + box.height / 4 },
          { steps: 8 },
        );

        await finger.to(0, -60);
        await finger.release();

        await expect
          .poll(() => steps.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
        await expect(sheet).toBeVisible();
      });
    });

    test.describe("while picking in a Library of one row", () => {
      test.use({ backend: libraryOf(2) });

      test("keeps the page still under the notice, and the bar docked", async ({
        page,
      }) => {
        const answer = Promise.withResolvers<StorageUse>();
        storageAnswer = answer.promise;
        await open(page, "/");
        const covers = page
          .getByRole("list", { name: "Series" })
          .getByRole("listitem");
        await selectByLongPress(page, covers.first());
        const bar = page.getByRole("group", { name: "Selected series" });
        await expect(bar).toBeVisible();
        await settle(bar);
        const before = await scrollRange(page);
        const docked = await boxOf(bar);

        answer.resolve(LOW);
        await noticeAtRest(page);

        expect(await scrollRange(page)).toBe(before);
        expect(await boxOf(bar)).toEqual(docked);
      });
    });

    test.describe("while picking in the Library", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          checkStorage: () => storageAnswer,
          librarySeries: () => ({ series: library, next: null }),
          librarySeriesCount: () => library.length,
        },
      });

      for (const [screen, scale] of SCREENS.flatMap((size) =>
        TEXT_SIZES.map((text) => [size, text] as const),
      )) {
        test(`ends the covers just above a notice over the docked bar, and keeps the bar docked, at ${String(screen.width)}x${String(screen.height)}, text at ${String(scale * 100)}%`, async ({
          page,
        }) => {
          await open(page, "/", { screen, scale });
          const covers = page
            .getByRole("list", { name: "Series" })
            .getByRole("listitem");
          await selectByLongPress(page, covers.nth(1));
          const bar = page.getByRole("group", { name: "Selected series" });
          await expect(bar).toBeVisible();
          const card = await noticeAtRest(page);

          const gap = async (): Promise<number> => {
            await scrollMain(page, PAST_THE_END);
            await framesPassed(page);
            const last = await covers.evaluateAll((all) =>
              Math.max(
                ...all.map((cover) => cover.getBoundingClientRect().bottom),
              ),
            );
            return (await boxOf(card)).y - last;
          };

          await expect
            .poll(async () => {
              const px = await gap();
              return px >= GAP - ROUNDING && px <= ROW_GAP + GAP + ROUNDING
                ? "just above"
                : px;
            })
            .toBe("just above");

          await settle(page.getByRole("main"));
          const docked = await boxOf(bar);
          expect(docked.y + docked.height).toBeCloseTo(
            viewportOf(page).height,
            0,
          );
        });
      }

      for (const screen of SCREENS) {
        for (const startsAtTheEnd of [false, true]) {
          test(`keeps the bar at the bottom in every frame on a page ${startsAtTheEnd ? "already at its end" : "scrolled to its end as picking starts"}, at ${String(screen.width)}x${String(screen.height)}`, async ({
            page,
          }) => {
            await open(page, "/", { screen });
            await noticeAtRest(page);
            await scrollMain(page, startsAtTheEnd ? PAST_THE_END : 0);
            await framesPassed(page);
            const covers = page
              .getByRole("list", { name: "Series" })
              .getByRole("listitem");

            const lifts = liftsOfThePickingBar(page, {
              scrollsToTheEnd: !startsAtTheEnd,
            });
            await selectByLongPress(
              page,
              startsAtTheEnd ? covers.last() : covers.first(),
            );

            expect(
              Math.max(...(await lifts).map(Math.abs)),
            ).toBeLessThanOrEqual(ROUNDING);
          });
        }
      }
    });
  },
);
