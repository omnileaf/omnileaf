import type { Locator, Page } from "@playwright/test";

import type {
  ReadingArrival,
  ReadingDirection,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  PAGE_COUNT,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const PAIRED_BOOK_PAGES = 5;
const PAIRED_LAST_PAGE = PAIRED_BOOK_PAGES - 1;
const STRIP_PAGES = 12;
const STRIP_LAST_PAGE = STRIP_PAGES - 1;
const TALL_STRIP_PAGE = { width: 800, height: 2400 } as const;
const SHORT_STRIP_PAGE = { width: 800, height: 200 } as const;
const SMALL_NUDGES_PX = [1, 40];
const LAST_PAGE = PAGE_COUNT - 1;
const ON_THE_LAST_PAGE = {
  reading: { state: "started", page: PAGE_COUNT },
  startPage: LAST_PAGE,
} as const;

type Heard =
  | {
      readonly kind: "restored";
      readonly page: number;
      readonly arrival: ReadingArrival;
    }
  | { readonly kind: "shown"; readonly page: number }
  | { readonly kind: "turnedPastEnd" };

const heard: Heard[] = [];

function hearing(openBook: FakeBackend["openBook"]): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND),
    openBook,
    readingRestored: (_id, page, _utcOffset, arrival) => {
      heard.push({ kind: "restored", page, arrival });
      return null;
    },
    pageShown: (_id, page) => {
      heard.push({ kind: "shown", page });
      return null;
    },
    turnedPastEnd: () => {
      heard.push({ kind: "turnedPastEnd" });
      return null;
    },
  };
}

function lastShown(): number | undefined {
  return heard.filter((one) => one.kind === "shown").at(-1)?.page;
}

test.beforeEach(() => {
  heard.length = 0;
});

function nextPage(page: Page): Locator {
  return page.getByRole("button", { name: "Next page", exact: true });
}

for (const direction of [
  "leftToRight",
  "rightToLeft",
] as const satisfies readonly ReadingDirection[]) {
  test.describe(`two pages at a time ending on a pair, ${direction}`, () => {
    test.use({
      backend: hearing(() => ({
        ...readerBook(NOT_STARTED, PAIRED_BOOK_PAGES),
        readingDirection: direction,
      })),
    });

    test("tells the core the last page once the pair holding it is shown", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.readerSettings.all",
          JSON.stringify({ layout: "two" }),
        );
      });
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("img", { name: "Page 1", exact: true }),
      ).toBeVisible();

      await nextPage(page).click();
      await nextPage(page).click();

      await expect(
        page.getByRole("img", {
          name: `Page ${String(PAIRED_BOOK_PAGES)}`,
          exact: true,
        }),
      ).toBeVisible();
      await expect.poll(lastShown).toBe(PAIRED_LAST_PAGE);
    });
  });
}

test.describe("a long strip ending on a short page", () => {
  test.use({
    backend: hearing(() => {
      const book = readerBook(NOT_STARTED, STRIP_PAGES);
      return {
        ...book,
        pages: book.pages.map((page, index) => ({
          ...page,
          size: index === STRIP_LAST_PAGE ? SHORT_STRIP_PAGE : TALL_STRIP_PAGE,
        })),
      };
    }),
  });

  async function openStripAtItsEnd(page: Page): Promise<Locator> {
    await markStripSeen(page, {
      [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const strip = page.locator("[data-strip]");
    await expect(strip).toBeVisible();
    await strip.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect.poll(lastShown).toBe(STRIP_LAST_PAGE);
    return strip;
  }

  test("tells the core the last page once the strip is scrolled to its end", async ({
    page,
  }) => {
    await openStripAtItsEnd(page);

    expect(lastShown()).toBe(STRIP_LAST_PAGE);
  });

  for (const nudge of SMALL_NUDGES_PX) {
    test(`stays on the last page when the strip is nudged up ${String(nudge)} px from its end`, async ({
      page,
    }) => {
      const strip = await openStripAtItsEnd(page);

      await strip.evaluate((element, by) => {
        element.scrollTop -= by;
      }, nudge);
      await framesPassed(page);
      await framesPassed(page);

      expect(lastShown()).toBe(STRIP_LAST_PAGE);
    });
  }

  test("leaves the last page once the strip is scrolled up a screen from its end", async ({
    page,
  }) => {
    const strip = await openStripAtItsEnd(page);

    await strip.evaluate((element) => {
      element.scrollTop -= element.clientHeight;
    });

    await expect.poll(lastShown).toBeLessThan(STRIP_LAST_PAGE);
  });
});

test.describe("paging back into the book before", () => {
  test.use({ backend: hearing((id) => ({ ...readerBook(NOT_STARTED), id })) });

  test("tells the core the book was paged back into, not opened", async ({
    page,
  }) => {
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();

    await page.keyboard.press("ArrowLeft");

    await expect
      .poll(() => heard.filter((one) => one.kind === "restored"))
      .toEqual([
        { kind: "restored", page: 0, arrival: "opened" },
        { kind: "restored", page: LAST_PAGE, arrival: "pagedBackInto" },
      ]);
  });
});

test.describe("a book opened on its last page", () => {
  test.use({ backend: hearing(() => readerBook(ON_THE_LAST_PAGE)) });

  test("tells the core once the reader turns forward from it", async ({
    page,
  }) => {
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", {
        name: `Page ${String(PAGE_COUNT)}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect
      .poll(() => heard)
      .toEqual([{ kind: "restored", page: LAST_PAGE, arrival: "opened" }]);

    await page.keyboard.press("ArrowRight");

    await expect.poll(() => heard.at(-1)).toEqual({ kind: "turnedPastEnd" });
  });
});
