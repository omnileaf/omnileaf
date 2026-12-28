import type { Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NOT_STARTED,
  PAGE_COUNT,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { chapters, SectionShelf } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const EARLIER = "0190a3e4-0000-8000-8000-0000000000e1";
const BEFORE_IT = "0190a3e4-0000-8000-8000-0000000000e2";
const MODE_KEY = "omnileaf.readingDirection.";
const LISTINGS_KEY = "omnileaf.seriesListings";
const GUIDES = {
  "omnileaf.readerGuide.leftToRight": "seen",
  "omnileaf.readerGuide.rightToLeft": "seen",
  "omnileaf.readerGuide.strip": "seen",
};

function joinedBook(): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    openBook: () => ({
      ...readerBook(NOT_STARTED),
      earlierSeries: [EARLIER, BEFORE_IT],
    }),
  };
}

/** Keeps settings from before the app starts, and notes each way the book is laid out from its first page on. */
async function start(
  page: Page,
  stored: Record<string, string>,
): Promise<() => Promise<string[]>> {
  await page.addInitScript(
    (entries) => {
      for (const [key, value] of Object.entries(entries)) {
        localStorage.setItem(key, value);
      }
      const seen: string[] = [];
      Object.assign(window, { layoutsSeen: seen });
      new MutationObserver(() => {
        const layout =
          document.querySelector("[data-strip]") === null
            ? document
                .querySelector("[data-direction]")
                ?.getAttribute("data-direction")
            : "strip";
        if (typeof layout === "string" && seen.at(-1) !== layout) {
          seen.push(layout);
        }
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
      });
    },
    { ...GUIDES, ...stored },
  );
  await servePages(page);
  return () =>
    page.evaluate(() =>
      "layoutsSeen" in window && Array.isArray(window.layoutsSeen)
        ? window.layoutsSeen.map(String)
        : [],
    );
}

async function openBook(page: Page): Promise<void> {
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

test.describe(
  "a book whose series took over another's books",
  { tag: "@native" },
  () => {
    test.use({ backend: joinedBook() });

    test("opens right to left at once, as the earlier series was read", async ({
      page,
    }) => {
      const layouts = await start(page, {
        [`${MODE_KEY}${EARLIER}`]: "rightToLeft",
      });

      await openBook(page);
      await page.keyboard.press("ArrowLeft");

      await expectOnPage(page, 2);
      expect(await layouts()).toEqual(["rtl"]);
    });

    test("opens as a strip at once, as the first series of a chain was read", async ({
      page,
    }) => {
      const layouts = await start(page, {
        [`${MODE_KEY}${BEFORE_IT}`]: "longStrip",
      });

      await openBook(page);

      await expect(page.locator("[data-strip]")).toBeVisible();
      expect(await layouts()).toEqual(["strip"]);
    });

    test("opens the way its own series was set, however the earlier one was read", async ({
      page,
    }) => {
      const layouts = await start(page, {
        [`${MODE_KEY}${EARLIER}`]: "rightToLeft",
        [`${MODE_KEY}${BOOK_SERIES_ID}`]: "leftToRight",
      });

      await openBook(page);

      expect(await layouts()).toEqual(["ltr"]);
    });

    test("goes on page by page where the series was read before one joined whose folder is read as a strip", async ({
      page,
    }) => {
      const layouts = await start(page, {
        [`omnileaf.readingMode.fromFolder.${EARLIER}`]: "longStrip",
        [`omnileaf.detectedStrip.${BOOK_SERIES_ID}`]: "paged",
      });

      await openBook(page);

      expect(await layouts()).toEqual(["ltr"]);
    });

    test("opens as a strip in a series never read when one joins whose folder is read as one", async ({
      page,
    }) => {
      const layouts = await start(page, {
        [`omnileaf.readingMode.fromFolder.${EARLIER}`]: "longStrip",
      });

      await openBook(page);

      await expect(page.locator("[data-strip]")).toBeVisible();
      expect(await layouts()).toEqual(["strip"]);
    });

    test("stays as the series was set since when the app starts again", async ({
      page,
    }) => {
      const layouts = await start(page, {
        [`${MODE_KEY}${EARLIER}`]: "rightToLeft",
      });
      await openBook(page);
      expect(await layouts()).toEqual(["rtl"]);

      await page.reload();
      await waitForTheBook(page);
      expect(await layouts()).toEqual(["rtl"]);

      await page.evaluate((key) => {
        localStorage.setItem(key, "automatic");
      }, `${MODE_KEY}${BOOK_SERIES_ID}`);
      await page.reload();
      await waitForTheBook(page);
      expect(await layouts()).toEqual(["ltr"]);
    });
  },
);

test.describe("a book that won't open in a series that took over another's", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => {
        throw new CommandFailure({
          code: "bookUnreadable",
          message: "the book didn't open",
        });
      },
      bookPlace: () => ({
        id: BOOK_ID,
        title: BOOK_TITLE,
        kind: null,
        numbers: null,
        series: BOOK_SERIES_ID,
        earlierSeries: [EARLIER],
        seriesNumber: 1,
        seriesTitle: BOOK_SERIES_TITLE,
        isInLibrary: true,
      }),
    },
  });

  test("looks the way the earlier series was set to", async ({ page }) => {
    await start(page, {
      [`omnileaf.readerSettings.scope.${EARLIER}`]: "series",
      [`omnileaf.readerSettings.series.${EARLIER}`]: JSON.stringify({
        controls: "matchApp",
      }),
    });

    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("heading", { name: "This book couldn’t be opened" }),
    ).toBeVisible();
    await expect(page.locator("main[data-theme='dark']")).toHaveCount(0);
  });
});

test.describe(
  "the page of a series that took over another's books",
  { tag: "@native" },
  () => {
    const shelf = new SectionShelf(chapters(1, 2, 3));
    const { seriesOverview, ...backend } = shelf.backend();

    test.use({
      backend: {
        ...backend,
        seriesOverview: async (id) => ({
          ...(await seriesOverview(id)),
          earlierSeries: [EARLIER],
        }),
      },
    });

    for (const [direction, name] of [
      ["ascending", "Sort: In order"],
      ["descending", "Sort: Newest first"],
    ] as const) {
      test(`lists the books ${direction}, as the earlier one did`, async ({
        page,
      }) => {
        await start(page, {
          [LISTINGS_KEY]: JSON.stringify({ [EARLIER]: { direction } }),
        });

        await page.goto(`/series/${SERIES_ID}`);

        await expect(
          page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: /^Sort/ }),
        ).toHaveAccessibleName(name);
      });
    }
  },
);
