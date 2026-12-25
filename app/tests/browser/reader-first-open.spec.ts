import type { Browser, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { NOT_STARTED, readerBook, servePages } from "./reader-book.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const COMPILED_WHILE_OPENING_LIMIT = 900;
const COMPILE_EVENT = "V8.CompileCode";
const COMPILE_CATEGORIES = ["v8", "disabled-by-default-v8.compile"];

const shelf = new FakeShelf([{ state: "read" }, { state: "read" }]);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
  },
});

function chromiumOf(page: Page): Browser {
  const browser = page.context().browser();
  if (browser === null) {
    throw new Error("the page has no browser to trace");
  }
  return browser;
}

function functionsCompiledIn(trace: Buffer): number {
  const { traceEvents } = JSON.parse(trace.toString()) as {
    traceEvents: { name: string }[];
  };
  return traceEvents.filter(({ name }) => name === COMPILE_EVENT).length;
}

test.describe("the first book opened", { tag: "@native" }, () => {
  testOnlyInItsWebview("android");

  test("finds most of the reader compiled already", async ({ page }) => {
    const browser = chromiumOf(page);
    await servePages(page);
    await page.goto(`/series/${SERIES_ID}`);
    const book = page.locator('main a[href^="/read/"]').last();
    await expect(book).toBeVisible();
    await page.waitForLoadState("networkidle");
    await browser.startTracing(page, { categories: COMPILE_CATEGORIES });

    await book.click();
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();

    const compiled = functionsCompiledIn(await browser.stopTracing());
    expect(compiled).toBeGreaterThan(0);
    expect(compiled).toBeLessThan(COMPILED_WHILE_OPENING_LIMIT);
  });
});
