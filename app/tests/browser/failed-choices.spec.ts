import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  notices,
  refused,
} from "./failed-actions.ts";
import { CommandFailure, commandsAsked } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  framesPassed,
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

test.describe("when the Library view could not be read", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: LIBRARY, next: null }),
      librarySeriesCount: () => LIBRARY.length,
      libraryView: refused,
      setLibraryView: refused,
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test("rolls back a view that could not be saved to the displayed default", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Don't send" }).click();
    const options = await openViewOptions(page);
    const grid = options.getByRole("radio", { name: "Grid", exact: true });
    await expect(grid).toBeChecked();

    await choose(options, "List");

    await expect(
      notices(page).filter({ hasText: "Couldn't keep that choice" }),
    ).toHaveCount(1);
    await framesPassed(page);
    await expect(grid).toBeChecked();
    expect(reports.offered).toHaveLength(1);
  });
});

test.describe("when the Library view read is delayed on return", () => {
  let reads: number;
  let saved: string[];
  let oldView: PromiseWithResolvers<typeof DEFAULT_LIBRARY_VIEW>;

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySeries: () => ({ series: LIBRARY, next: null }),
      librarySeriesCount: () => LIBRARY.length,
      libraryView: () => {
        reads += 1;
        return reads === 1 ? DEFAULT_LIBRARY_VIEW : oldView.promise;
      },
      setLibraryView: (view) => {
        saved.push(view.display);
        return view.display === "list" ? null : refused();
      },
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test.beforeEach(() => {
    reads = 0;
    saved = [];
    oldView = Promise.withResolvers();
  });

  test("rolls back to List after a delayed read returns the old Grid view", async ({
    page,
  }) => {
    await page.goto("/");
    const series = page.getByRole("list", { name: "Series" });
    await expect(series.getByRole("listitem")).toHaveCount(LIBRARY.length);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "History" }).click();
    await expect(page).toHaveURL(/\/history$/u);
    await nav.getByRole("link", { name: "Library" }).click();
    const options = await openViewOptions(page);
    await expect.poll(() => reads).toBe(2);
    const list = options.getByRole("radio", { name: "List", exact: true });

    await choose(options, "List");
    await expect.poll(() => saved).toEqual(["list"]);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(1);
    oldView.resolve(DEFAULT_LIBRARY_VIEW);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    await choose(options, "Compact");

    await expectOnlyTheFailureNotice(
      page,
      "Couldn't keep that choice",
      reports,
    );
    await expect(list).toBeChecked();
    expect(saved).toEqual(["list", "compact"]);
  });
});
