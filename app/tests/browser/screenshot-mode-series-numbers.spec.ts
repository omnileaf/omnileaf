import type { Locator, Page } from "@playwright/test";

import type { LibraryListing } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { expect, test } from "./fixtures.ts";
import { pressControl } from "./reader-book.ts";
import { sampleLibraryOn } from "./screens.ts";

const IN_PROGRESS = 4;
const SERIES_ID = sampleSeriesId(IN_PROGRESS);
const STAND_IN = /Series \d{2,}/;
const backend = sampleLibraryOn("android");
const DEFAULT_LISTING: LibraryListing = {
  sort: { by: "title", direction: "ascending" },
  filter: {
    unread: "any",
    started: "any",
    finished: "any",
    formats: [],
    languages: [],
    tags: [],
    adult: "any",
    bookmarked: "any",
    smart: [],
  },
};
const NEWEST_FIRST_UNREAD: LibraryListing = {
  sort: { by: "dateAdded", direction: "descending" },
  filter: { ...DEFAULT_LISTING.filter, unread: "only" },
};

test.use({ backend });

test.beforeEach(async ({ page }) => {
  await backend.setLibraryListing(DEFAULT_LISTING);
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.screenshotMode",
      JSON.stringify({ activity: { kind: "on" } }),
    );
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
});

async function standInIn(place: Locator): Promise<string> {
  await expect(place).toContainText(STAND_IN);
  const text = (await place.innerText()).trim();
  const standIn = STAND_IN.exec(text);
  if (standIn === null) {
    throw new Error(`no series stand-in in "${text}"`);
  }
  return standIn[0];
}

function seriesLink(page: Page): Locator {
  return page
    .getByRole("main")
    .locator(`a[href$="/series/${SERIES_ID}"]`)
    .first();
}

async function inTheLibrary(page: Page): Promise<string> {
  await page.goto("/");
  return standInIn(seriesLink(page));
}

test.describe("a series' stand-in number", { tag: "@native" }, () => {
  test("stays the same in the library however it's sorted and filtered", async ({
    page,
  }) => {
    const asListed = await inTheLibrary(page);

    await backend.setLibraryListing(NEWEST_FIRST_UNREAD);
    const sortedAndFiltered = await inTheLibrary(page);

    expect(sortedAndFiltered).toBe(asListed);
  });

  test("is the same in the library, History, search, the series page and the reader", async ({
    page,
  }) => {
    const realTitle = (await backend.seriesOverview(SERIES_ID)).title;
    const history = await backend.readingHistory(null, { kind: "everything" });
    const book = history.entries.find(
      (entry) => entry.series === SERIES_ID,
    )?.book;
    if (book === undefined) {
      throw new Error("the sample library has no read of this series");
    }
    const inLibrary = await inTheLibrary(page);

    await page.goto("/history");
    const inHistory = await standInIn(
      page.locator(`[data-history-book="${book}"]`).first(),
    );

    await page.goto("/search");
    await page.getByLabel("Search your library").first().fill(realTitle);
    const inSearch = await standInIn(
      seriesLink(page).or(page.getByRole("option")).first(),
    );

    await page.goto(`/series/${SERIES_ID}`);
    const onItsPage = await standInIn(page.getByRole("heading", { level: 1 }));

    await page.goto(`/read/${book}`);
    await pressControl(
      page.getByRole("button", { name: /Jump to a book$/ }).first(),
    );
    const inTheReader = await standInIn(
      page.getByText(/ · \d+ books$/).first(),
    );

    expect([inHistory, inSearch, onItsPage, inTheReader]).toEqual([
      inLibrary,
      inLibrary,
      inLibrary,
      inLibrary,
    ]);
  });
});
