import type { Locator, Page } from "@playwright/test";

import type {
  ReadingArrival,
  ReadingDirection,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  PAGE_COUNT,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  servePageSized,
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

test.describe(
  "a book stopped one page before its end",
  { tag: "@native" },
  () => {
    const nextToLast = PAIRED_LAST_PAGE - 1;
    const stopped = {
      reading: { state: "started", page: PAIRED_LAST_PAGE },
      startPage: nextToLast,
    } as const;
    const restored = {
      kind: "restored",
      page: nextToLast,
      arrival: "opened",
    } as const;
    let endsShortThenTall = false;

    test.use({
      reducedMotion: "reduce",
      backend: hearing(() => {
        const book = readerBook(stopped, PAIRED_BOOK_PAGES);
        return {
          ...book,
          pages: book.pages.map((page, index) =>
            !endsShortThenTall || index < nextToLast
              ? page
              : {
                  ...page,
                  size:
                    index === nextToLast ? SHORT_STRIP_PAGE : TALL_STRIP_PAGE,
                },
          ),
        };
      }),
    });

    async function open(
      page: Page,
      stored: Readonly<Record<string, string>>,
    ): Promise<void> {
      await markStripSeen(page, stored);
      await servePages(page);
      if (endsShortThenTall) {
        await servePageSized(page, nextToLast, SHORT_STRIP_PAGE);
      }
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("img", { name: "Page 4", exact: true }),
      ).toBeVisible();
      await expect.poll(() => heard).toHaveLength(1);
    }

    async function showControls(page: Page): Promise<void> {
      if (
        await page
          .getByRole("button", { name: "Show the controls" })
          .isVisible()
      ) {
        await page.keyboard.press("m");
      }
    }

    async function pressTwoPages(page: Page): Promise<void> {
      await showControls(page);
      await pressControl(
        page
          .getByRole("group", { name: "Quick settings" })
          .getByRole("button", { name: "Two pages" }),
      );
    }

    test.beforeEach(() => {
      endsShortThenTall = false;
    });

    test("isn't read to its end when Two pages brings the last page into view", async ({
      page,
    }) => {
      await open(page, {
        "omnileaf.readerSettings.all": JSON.stringify({ layout: "one" }),
      });

      await pressTwoPages(page);
      await expect(
        page.getByRole("img", { name: "Page 5", exact: true }),
      ).toBeVisible();
      await framesPassed(page);
      expect(heard).toEqual([restored]);

      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => heard)
        .toEqual([
          restored,
          { kind: "shown", page: PAIRED_LAST_PAGE },
          { kind: "turnedPastEnd" },
        ]);
    });

    test("isn't read to its end by opening on a pair that holds the last page", async ({
      page,
    }) => {
      await open(page, {
        "omnileaf.readerSettings.all": JSON.stringify({ layout: "two" }),
      });
      await expect(
        page.getByRole("img", { name: "Page 5", exact: true }),
      ).toBeVisible();
      await framesPassed(page);
      expect(heard).toEqual([restored]);

      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => heard)
        .toEqual([
          restored,
          { kind: "shown", page: 1 },
          { kind: "shown", page: PAIRED_LAST_PAGE },
        ]);

      await pressTwoPages(page);
      await framesPassed(page);
      expect(lastShown()).toBe(PAIRED_LAST_PAGE);
    });

    test("isn't read to its end by opening as a strip that shows the last page", async ({
      page,
    }) => {
      endsShortThenTall = true;
      await open(page, {
        [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
      });
      const strip = page.locator("[data-strip]");
      await expect(
        strip.getByRole("img", { name: "Page 5", exact: true }),
      ).toBeInViewport();
      await framesPassed(page);
      await framesPassed(page);
      expect(heard).toEqual([restored]);

      await strip.evaluate((element) => {
        element.scrollTop += element.clientHeight / 2;
      });
      await expect.poll(lastShown).toBe(PAIRED_LAST_PAGE);
    });

    test("isn't read to its end by turning into a strip that shows the last page", async ({
      page,
    }) => {
      endsShortThenTall = true;
      await open(page, {
        [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
      });
      await showControls(page);
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      await panelAtRest(page);
      const mode = page.getByRole("combobox", { name: "Reading mode" });
      if ((await mode.evaluate(({ tagName }) => tagName)) === "SELECT") {
        await mode.selectOption({ label: "Long strip" });
      } else {
        await mode.click();
        await page.getByRole("option", { name: "Long strip" }).click();
      }

      const strip = page.locator("[data-strip]");
      await expect(strip).toBeVisible();
      await page.keyboard.press("Escape");
      await framesPassed(page);
      await framesPassed(page);
      expect(heard).toEqual([restored]);

      await strip.evaluate((element) => {
        element.scrollTop += element.clientHeight / 2;
      });
      await expect.poll(lastShown).toBe(PAIRED_LAST_PAGE);
    });
  },
);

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
