import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  refused,
} from "./failed-actions.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { choose, openViewOptions } from "./view-options.ts";

const LIBRARY = sampleSeries(4);
const reports = new ErrorReports();

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    libraryAdultContent: () => NEW_ADULT_CONTENT,
    setLibraryAdultContent: refused,
    setLibraryView: refused,
    offerInterfaceErrorReport: reports.offer,
  },
});

test.beforeEach(() => {
  reports.clear();
});

test("says the 18+ treatment chosen was not kept, in one notice and no error dialog", async ({
  page,
}) => {
  await page.goto("/settings/library/adult-content");

  await page
    .getByRole("radiogroup", { name: "18+ content" })
    .getByRole("radio", { name: "Hide", exact: true })
    .click();

  await expectOnlyTheFailureNotice(page, "Couldn't keep that choice", reports);
});

test("says the library view chosen was not kept, in one notice and no error dialog", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem"),
  ).toHaveCount(LIBRARY.length);
  const options = await openViewOptions(page);

  await choose(options, "List");

  await expectOnlyTheFailureNotice(page, "Couldn't keep that choice", reports);
});
