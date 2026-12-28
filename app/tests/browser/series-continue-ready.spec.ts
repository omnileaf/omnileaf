import type { Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { NOT_STARTED, readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const LIBRARY_CHANGED = "library-changed";
const CONTINUED = 1;
const AFTER_IT = 2;

interface CoreAsked {
  readonly order: string[];
  readonly readied: [string, string, string][];
  readonly generations: string[];
  readonly dropped: string[];
  readonly listed: string[];
}

let shelf = new FakeShelf([]);
let seriesReads: HeldReads = { isHolding: false, waiting: [] };
function nothingAsked(): CoreAsked {
  return { order: [], readied: [], generations: [], dropped: [], listed: [] };
}

let asked = nothingAsked();

test.beforeEach(() => {
  seriesReads = { isHolding: false, waiting: [] };
  asked = nothingAsked();
  shelf = new FakeShelf([
    { state: "read" },
    { state: "started", page: 3 },
    { state: "notStarted" },
  ]);
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: async (id) => {
      await answerOnceReleased(seriesReads);
      return shelf.backend().seriesOverview(id);
    },
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    readyBook: (id, crop, cause, generation) => {
      asked.order.push("ready");
      asked.readied.push([id, crop, cause]);
      asked.generations.push(generation);
      return null;
    },
    listBookFolder: (id) => {
      asked.listed.push(id);
      return null;
    },
    dropReadyBook: (generation) => {
      asked.order.push("drop");
      asked.dropped.push(generation);
    },
    openBook: (id) => {
      asked.order.push("open");
      return { ...readerBook(NOT_STARTED), id };
    },
  },
});

function idOf(index: number): string {
  const book = shelf.books[index];
  if (book === undefined) {
    throw new Error(`the shelf holds no book ${String(index)}`);
  }
  return book.id;
}

function continueLink(page: Page) {
  return page.locator(`main a[href="/read/${idOf(CONTINUED)}"]`).first();
}

async function openTheSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(continueLink(page)).toBeVisible();
}

test.describe("readying the book Continue names", { tag: "@native" }, () => {
  test("asks the core to ready it once, as the series page shows", async ({
    page,
  }) => {
    await openTheSeries(page);

    await expect
      .poll(() => asked.readied)
      .toEqual([[idOf(CONTINUED), "whole", "seriesShown"]]);
    expect(asked.dropped).toEqual([]);
  });

  test("keeps it ready for the reader when Continue opens it", async ({
    page,
  }) => {
    await servePages(page);
    await openTheSeries(page);
    await expect.poll(() => asked.readied).toHaveLength(1);

    await continueLink(page).click();

    await expect(page).toHaveURL(new RegExp(`/read/${idOf(CONTINUED)}$`));
    await expect.poll(() => asked.order).toEqual(["ready", "open"]);
  });

  test("drops it when the series page is left for another page", async ({
    page,
  }) => {
    await openTheSeries(page);
    await expect.poll(() => asked.readied).toHaveLength(1);

    await page
      .getByRole("main")
      .getByRole("link", { name: /^(Library|Back to the library)$/ })
      .click();

    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => asked.dropped).toEqual(asked.generations);
  });

  test("readies the next one once the first was read", async ({ page }) => {
    await openTheSeries(page);
    await expect.poll(() => asked.readied).toHaveLength(1);
    const [stale = ""] = asked.generations;
    const next = idOf(AFTER_IT);
    shelf.finishReading(idOf(CONTINUED));

    await emitFakeEvent(page, LIBRARY_CHANGED);

    await expect
      .poll(() => asked.readied.at(-1))
      .toEqual([next, "whole", "seriesShown"]);
    expect(asked.dropped).toContain(stale);
  });

  test("readies nothing for the book just read while the card waits for the next one", async ({
    page,
  }) => {
    await servePages(page);
    await openTheSeries(page);
    await continueLink(page).click();
    await expect.poll(() => asked.order).toEqual(["ready", "open"]);
    shelf.finishReading(idOf(CONTINUED));
    seriesReads.isHolding = true;

    await page.goBack();
    await expect(page.locator("[aria-busy=true]").first()).toBeVisible();
    await framesPassed(page);

    expect(asked.readied).toEqual([[idOf(CONTINUED), "whole", "seriesShown"]]);
    releaseEvery(seriesReads);
    await expect
      .poll(() => asked.readied)
      .toEqual([
        [idOf(CONTINUED), "whole", "seriesShown"],
        [idOf(AFTER_IT), "whole", "seriesShown"],
      ]);
  });

  test("lists the folder of a series read to its end as its page shows, and again after the library changes", async ({
    page,
  }) => {
    shelf = new FakeShelf([{ state: "read" }, { state: "read" }]);
    await page.goto(`/series/${SERIES_ID}`);

    await expect.poll(() => asked.listed).toEqual([idOf(0)]);
    await emitFakeEvent(page, LIBRARY_CHANGED);

    await expect.poll(() => asked.listed).toEqual([idOf(0), idOf(0)]);
    expect(asked.readied).toEqual([]);
  });

  test("lists no folder itself where Continue makes a book ready", async ({
    page,
  }) => {
    await openTheSeries(page);
    await expect.poll(() => asked.readied).toHaveLength(1);

    expect(asked.listed).toEqual([]);
  });

  test("readies nothing in a series read to its end", async ({ page }) => {
    shelf = new FakeShelf([{ state: "read" }, { state: "read" }]);
    await page.goto(`/series/${SERIES_ID}`);
    await expect(page.getByRole("link", { name: /v02/ }).first()).toBeVisible();

    expect(asked.order).toEqual([]);
  });
});
