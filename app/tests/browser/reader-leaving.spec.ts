import type { Locator } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  NEXT_BOOK,
  NOT_STARTED,
  PREVIOUS_BOOK,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const LIBRARY_URL = /\/$/;
const READER_URL = /\/read\//;
const SERIES_URL = new RegExp(`/series/${SERIES_ID}$`);
const shelf = new FakeShelf([{ state: "notStarted" }]);
let seriesAnswers = Promise.withResolvers<undefined>();

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({
      series: sampleSeries(1).map((series) => ({
        ...series,
        id: SERIES_ID,
        title: SERIES_TITLE,
      })),
      next: null,
    }),
    seriesOverview: async (id) => {
      await seriesAnswers.promise;
      return shelf.backend().seriesOverview(id);
    },
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: (id) => ({
      ...readerBook(NOT_STARTED),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
  },
});

/** Presses in the task after Back takes hold, as the series page waits only a moment for its answer before it takes the reader's place. */
async function pressWhileLeaving(button: Locator): Promise<void> {
  await button.evaluate(
    (element: HTMLElement) =>
      new Promise<void>((resolve) => {
        window.addEventListener(
          "popstate",
          () => {
            setTimeout(() => {
              element.click();
              resolve();
            });
          },
          { once: true },
        );
        history.back();
      }),
  );
}

for (const [step, neighbour] of [
  ["Previous", PREVIOUS_BOOK],
  ["Next", NEXT_BOOK],
] as const) {
  test(
    `goes back to the series though ${step} chapter is pressed while the reader leaves`,
    { tag: "@native" },
    async ({ page }) => {
      seriesAnswers = Promise.withResolvers<undefined>();
      seriesAnswers.resolve(undefined);
      const heading = page.getByRole("heading", {
        level: 1,
        name: SERIES_TITLE,
      });
      const main = page.getByRole("main");
      await servePages(page);
      await page.goto("/");
      await main
        .getByRole("link", { name: new RegExp(SERIES_TITLE) })
        .first()
        .click();
      await expect(heading).toBeVisible();
      await main
        .getByRole("link", { name: new RegExp(shelf.titleOf(0)) })
        .first()
        .click();
      await expect(page).toHaveURL(READER_URL);
      await waitForTheBook(page);
      const chapter = page.getByRole("link", {
        name: `${step} chapter: ${neighbour.title}`,
      });

      seriesAnswers = Promise.withResolvers<undefined>();
      await pressWhileLeaving(chapter);
      seriesAnswers.resolve(undefined);

      await expect(heading).toBeVisible();
      await expect(page).toHaveURL(SERIES_URL);
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY_URL);
    },
  );
}
