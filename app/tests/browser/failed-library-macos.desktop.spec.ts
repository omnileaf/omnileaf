import type { Locator, Page } from "@playwright/test";

import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  refused,
} from "./failed-actions.ts";
import {
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(4);
const reports = new ErrorReports();

testOnlyInItsWebview("macos");
test.use({
  platform: "macos",
  viewport: { width: 1280, height: 800 },
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
    showSeriesInFolder: refused,
    offerInterfaceErrorReport: reports.offer,
  },
});

test.beforeEach(() => {
  reports.clear();
});

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

test("says the folder couldn't be opened once, however many series are picked", async ({
  page,
}) => {
  await page.goto("/");
  await expect(covers(page).getByRole("listitem")).toHaveCount(LIBRARY.length);
  await covers(page)
    .getByRole("link")
    .nth(0)
    .click({ modifiers: ["Meta"] });
  await covers(page)
    .getByRole("checkbox")
    .nth(1)
    .click({ modifiers: ["Meta"] });
  await covers(page)
    .locator("[data-pickable-link]")
    .nth(0)
    .click({ button: "right" });

  await page.getByRole("menuitem", { name: "Show in Finder" }).click();

  await expectOnlyTheFailureNotice(
    page,
    "Couldn’t open the folder. Try again.",
    reports,
  );
});
