import type { Locator, Page } from "@playwright/test";

import type { StorageUse } from "../../src/lib/ipc/bindings.ts";
import {
  accessibilityViolations,
  appPageShown,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const GAP = 16;
const ROW_GAP = 16;
const ROUNDING = 0.5;
const GIGABYTE = 1_000_000_000;
const NOTICE_WAIT_MS = 15_000;
const PAST_THE_END = 1_000_000;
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

test.use({
  backend: {
    ...sample.backend,
    checkStorage: () => storageAnswer,
  },
});

const LONG_SERIES = {
  ...DEFAULT_BACKEND,
  ...shelf.backend(),
  checkStorage: () => storageAnswer,
};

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

async function open(
  page: Page,
  path: string,
  {
    screen = COMMON,
    scale = 1,
    language = "en",
  }: {
    screen?: (typeof SCREENS)[number];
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

    test.describe("in a sheet under the notice", () => {
      const tags = Array.from(
        { length: 24 },
        (_, index) => `Sample tag ${String(index + 1)}`,
      );
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          ...shelf.backend(),
          checkStorage: () => storageAnswer,
          seriesLabels: () => ({
            keepsLabels: true,
            categories: [],
            tags: tags.map((tag) => ({ tag, holding: 1 })),
            suggestedTags: [],
          }),
        },
      });

      test("lets the last row of Categories and tags clear the notice above its buttons", async ({
        page,
      }) => {
        await open(page, SERIES_PAGE, { screen: NARROW });
        const card = await noticeAtRest(page);
        await page
          .getByRole("button", {
            name: `More for ${SERIES_TITLE}`,
            exact: true,
          })
          .click();
        await page
          .getByRole("menuitem", { name: "Categories and tags…" })
          .click();
        const sheet = page.getByRole("dialog", { name: "Categories and tags" });
        await expect(sheet).toBeVisible();
        await settle(sheet);
        await settle(card.locator(".."));
        const last = sheet.getByRole("button", { name: /Sample tag/ }).last();

        await expect
          .poll(async () => {
            await last.evaluate((row) => {
              row
                .closest(".overflow-y-auto")
                ?.scrollTo({ top: Number.MAX_SAFE_INTEGER });
            });
            const row = await boxOf(last);
            return (await boxOf(card)).y - (row.y + row.height);
          })
          .toBeGreaterThanOrEqual(GAP - ROUNDING);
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

      for (const scale of TEXT_SIZES) {
        test(`ends the covers just above a notice over the docked bar, and keeps the bar docked, at ${String(scale * 100)}%`, async ({
          page,
        }) => {
          await open(page, "/", { scale });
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

          const docked = await boxOf(bar);
          expect(docked.y + docked.height).toBeCloseTo(
            viewportOf(page).height,
            0,
          );
        });
      }
    });
  },
);
