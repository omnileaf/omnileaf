import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SAVED = "Details saved";
const SAVED_NOTE = "Your changes show only in Omnileaf.";
const DETAILS: SeriesDetails = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
};
const shelf = new FakeShelf([{ state: "notStarted" }]);

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    keepsDetailEdits: () => true,
    seriesDetails: () => DETAILS,
    editSeriesDetailsUndoable: () => 1,
  },
});

async function saveDetails(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("The Harbour Gate");
  await page.getByRole("button", { name: "Save" }).click();
  const notice = page
    .getByRole("region", { name: /^Notifications/u })
    .getByRole("listitem")
    .filter({ hasText: SAVED });
  await expect(notice).toBeVisible();
  await settle(notice);
  return notice;
}

test.describe(
  "what a screen reader hears from an Android phone's snackbar",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
    });

    test("is the title, then the body, each once, as on every other look", async ({
      page,
    }) => {
      const notice = await saveDetails(page);

      await expect(notice).toMatchAriaSnapshot(`
        - listitem:
          - paragraph: ${SAVED}
          - paragraph: ${SAVED_NOTE}
          - button "Undo"
          - button "Dismiss"
      `);
    });

    test("runs Details saved into its note as one sentence, as its board draws it", async ({
      page,
    }) => {
      const notice = await saveDetails(page);

      await expect(
        notice.getByText(`${SAVED}. ${SAVED_NOTE}`, { exact: true }),
      ).toBeVisible();
    });

    test("finds the title and the body by their words once each", async ({
      page,
    }) => {
      const notice = await saveDetails(page);

      await expect(notice.getByText(SAVED)).toHaveCount(1);
      await expect(notice.getByText(SAVED_NOTE)).toHaveCount(1);
    });
  },
);
