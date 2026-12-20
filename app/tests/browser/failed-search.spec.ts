import { ErrorReports, refused } from "./failed-actions.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { searchQuery } from "../../src/lib/search/search-route.ts";

const reports = new ErrorReports();
let countsRefused = 0;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySearch: refused,
    librarySearchChapters: refused,
    librarySearchCount: () => {
      countsRefused += 1;
      return refused();
    },
    offerInterfaceErrorReport: reports.offer,
  },
});

test.beforeEach(() => {
  reports.clear();
  countsRefused = 0;
});

test("says the search failed on its page, with no problem report over it", async ({
  page,
}) => {
  await page.goto(`/search${searchQuery("Sample")}`);

  await expect(
    page
      .getByRole("main")
      .getByText("Couldn’t search your library. Try again.")
      .first(),
  ).toBeVisible();
  await expect.poll(() => countsRefused).toBeGreaterThan(0);
  await framesPassed(page);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(reports.offered).toEqual([]);
});

test.describe("when only the count fails", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      librarySearch: () => ({ series: [], next: null }),
      librarySearchCount: refused,
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test("still offers to report the problem, since the page doesn't say", async ({
    page,
  }) => {
    await page.goto(`/search${searchQuery("Sample")}`);

    await expect(
      page.getByRole("heading", { name: "Something went wrong" }),
    ).toBeVisible();
  });
});
