import type { Locator, Page } from "@playwright/test";

import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  refused,
} from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(3).map((series) => ({
  ...series,
  unreadCount: 2,
  continuesFrom: null,
}));
const reports = new ErrorReports();

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: [...LIBRARY], next: null }),
  librarySeriesCount: () => LIBRARY.length,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
  offerInterfaceErrorReport: reports.offer,
};

test.skip(({ hasTouch }) => hasTouch, "a pointer right-clicks");

test.beforeEach(() => {
  reports.clear();
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

test.describe("series marked read, when the Undo is refused", () => {
  test.use({
    backend: {
      ...BACKEND,
      markSeriesRead: () => 1,
      undoLibraryChange: refused,
    },
  });

  test("says the Undo failed, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/");
    const links = seriesList(page).getByRole("link");
    await expect(links).toHaveCount(LIBRARY.length);
    await links.nth(1).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Mark as read" }).click();

    await page
      .getByRole("region", { name: /^Notifications/u })
      .getByRole("button", { name: "Undo" })
      .click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t undo. Try again.",
      reports,
    );
  });
});
