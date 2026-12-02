import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  notices,
  refused,
} from "./failed-actions.ts";
import { CommandFailure } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  LARGE_MIN_WIDTH,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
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
    setLibraryListing: refused,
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

  const hide = page
    .getByRole("radiogroup", { name: "18+ content" })
    .getByRole("radio", { name: "Hide", exact: true });

  await hide.click();

  await expectOnlyTheFailureNotice(page, "Couldn't keep that choice", reports);
  await expect(hide).not.toBeChecked();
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
  await expect(
    options.getByRole("radio", { name: "List", exact: true }),
  ).not.toBeChecked();
});

test("says the sort chosen was not kept, in one notice and no error dialog, and goes back to the sort kept", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem"),
  ).toHaveCount(LIBRARY.length);
  await page
    .getByRole("main")
    .getByRole("button", { name: /^Sort and filter/ })
    .click();
  const panel = page.getByRole(
    viewportOf(page).width >= LARGE_MIN_WIDTH ? "complementary" : "dialog",
    { name: "Sort and filter" },
  );
  await settle(panel);
  const sort = panel.getByRole("combobox", { name: "Sort by" });

  await sort.selectOption("Recently read");

  await expectOnlyTheFailureNotice(page, "Couldn't keep that choice", reports);
  await expect(sort).toHaveValue("title");
});

test.describe("a call the core never saw", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: LIBRARY, next: null }),
      librarySeriesCount: () => LIBRARY.length,
      setLibraryView: () => {
        throw new CommandFailure("invalid args `view` for command" as never);
      },
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test("still reaches the error report, with no notice saying the choice was not kept", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("list", { name: "Series" }).getByRole("listitem"),
    ).toHaveCount(LIBRARY.length);
    const options = await openViewOptions(page);

    await choose(options, "List");

    await expect.poll(() => reports.offered.length).toBe(1);
    await expect(
      notices(page).filter({ hasText: "Couldn't keep that choice" }),
    ).toHaveCount(0);
  });
});
