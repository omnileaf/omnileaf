import { expect, test } from "vitest";

import type { LibraryListing } from "#lib/ipc/bindings.ts";
import type { FakeBackend } from "#lib/ipc/fake-backend.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";

import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import { LONG_TITLE, sampleSeriesId } from "./sample-library.ts";

const NEWEST_FIRST: LibraryListing = {
  ...NEW_LIBRARY_LISTING,
  sort: { by: "dateAdded", direction: "descending" },
};
const ALL_BOOKS = { shown: "all", direction: "ascending" } as const;

function backendFor(search = "") {
  return sampleBackend(scenarioFrom(new URLSearchParams(search)), {
    emit: () => undefined,
  });
}

const designs = () => backendFor("?content=designs");

async function tiles(backend: FakeBackend) {
  const page = await backend.librarySeries(null, NEWEST_FIRST);
  return page.series;
}

async function booksOf(backend: FakeBackend, series: number) {
  const page = await backend.seriesBooks(
    sampleSeriesId(series),
    ALL_BOOKS,
    null,
  );
  return page.books;
}

test("keeps the default sample as it was when no content is asked for", async () => {
  for (const asked of ["", "?content=sideways", "?content=sample"]) {
    const backend = backendFor(asked);
    const shown = await tiles(backend);

    expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(21);
    expect(shown).toHaveLength(21);
    expect(shown[3]?.title).toBe(LONG_TITLE);
    expect(shown[10]?.unreadCount).toBe(7);
    expect((await backend.libraryAdultContent()).treatment).toBe("show");
    expect(
      (await backend.libraryFolders(null)).folders.map(({ name }) => name),
    ).toEqual(["Omnileaf", "Sample Comics"]);
  }
});

test("draws the twelve series of the designs' Library, in their order", async () => {
  const backend = designs();
  const shown = await tiles(backend);

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(12);
  expect(shown.map(({ title }) => title)).toEqual([
    "Sample Series 01",
    "Sample Series 04",
    "Sample Series 02",
    LONG_TITLE,
    "Sample Series 03",
    "Sample Series 05",
    "Sample Series 06",
    "Sample Series 08",
    "Sample Series 09",
    "Sample Series 10",
    "Sample Series 11",
    "Sample Series 12",
  ]);
  expect(shown.map(({ bookCount }) => bookCount)).toEqual([
    12, 8, 5, 3, 22, 1, 9, 4, 14, 2, 154, 30,
  ]);
  expect(shown.map(({ unreadCount }) => unreadCount)).toEqual([
    3, 6, 0, 1, 22, 0, 2, 4, 0, 2, 7, 30,
  ]);
});

test("keeps Series 07 as an 18+ series the designs' Library leaves out", async () => {
  const backend = designs();

  expect((await backend.libraryAdultContent()).treatment).toBe("hide");
  expect(
    (await tiles(backend)).some(({ title }) => title === "Sample Series 07"),
  ).toBe(false);
});

test("opens Sample Series 04 with the eight books the designs draw", async () => {
  const books = await booksOf(designs(), 4);

  expect(books.map(({ title }) => title)).toEqual(
    Array.from({ length: 8 }, (_, index) => `Volume ${String(index + 1)}`),
  );
  expect(books.map(({ reading }) => reading.state)).toEqual([
    "read",
    "read",
    "started",
    "notStarted",
    "started",
    "notStarted",
    "notStarted",
    "notStarted",
  ]);
  expect(books[2]?.pageCount).toBe(192);
  expect(books.filter(({ isBookmarked }) => isBookmarked)).toHaveLength(2);
  expect(books[7]?.isNew).toBe(true);
});

test("tells the designs' Series 04 summary, tags and writer", async () => {
  const backend = designs();
  const details = await backend.seriesOverview(sampleSeriesId(4));

  expect(details.summary).toBe(
    "A lighthouse keeper’s apprentice spends a winter at the harbour gate, writing letters to a sister across the northern sea.",
  );
  expect(details.tags).toEqual(["Slice of life", "Seinen", "Sea", "Letters"]);
  expect(details.creators.map(({ name }) => name)).toEqual(["Author A"]);
});

const HISTORY_READS = [
  ["Sample Series 04", "Volume 3", 14, 192],
  ["Sample Series 07", "Volume 2", 41, 180],
  ["Sample Series 01", "Volume 1", "end", 0],
  ["Sample Series 06", "Issue 8", 3, 24],
  ["Sample Series 03", "Chapter 4", 18, 40],
  ["Sample Series 10", "Book 1", 120, 310],
];

async function historyReads(backend: FakeBackend) {
  const { entries } = await backend.readingHistory(null, {
    kind: "books",
    matching: "",
  });
  return entries.map(({ seriesTitle, bookTitle, readTo }) => [
    seriesTitle,
    bookTitle,
    readTo.state === "page" ? readTo.page : "end",
    readTo.state === "page" ? readTo.pageCount : 0,
  ]);
}

async function showAdult(backend: FakeBackend): Promise<void> {
  await backend.setLibraryAdultContent({
    treatment: "show",
    countsAgeRatings: true,
  });
}

test("lists the reads the designs' History draws, newest first, leaving out the 18+ series under Hide", async () => {
  const backend = designs();

  expect(await historyReads(backend)).toEqual(
    HISTORY_READS.filter(([title]) => title !== "Sample Series 07"),
  );

  await showAdult(backend);

  expect(await historyReads(backend)).toEqual(HISTORY_READS);
});

const HIDING_WAYS = [
  {
    way: "screenshot mode is on",
    hide: (backend: FakeBackend) => backend.setScreenshotMode(true),
  },
  {
    way: "18+ content is set to Hide",
    hide: (backend: FakeBackend) =>
      backend.setLibraryAdultContent({
        treatment: "hide",
        countsAgeRatings: true,
      }),
  },
];

async function whatIsShown(backend: FakeBackend) {
  const everything = { kind: "everything" } as const;
  const text = { text: "Sample Series 0", filter: NEWEST_FIRST.filter };
  const [overview, categories] = await Promise.all([
    backend.seriesOverview(sampleSeriesId(4)),
    backend.libraryCategories(),
  ]);
  const reading = categories.find(({ name }) => name === "Reading")?.id ?? "";
  return {
    listed: (await tiles(backend)).map(({ title }) => title),
    count: await backend.librarySeriesCount(NEWEST_FIRST.filter),
    history: await historyReads(backend),
    started: (await backend.readingHistory(null, everything)).entries.map(
      ({ seriesTitle }) => seriesTitle,
    ),
    historySeries: (await backend.historySeries()).map(({ title }) => title),
    found: (await backend.librarySearch(null, text)).series.map(
      ({ title }) => title,
    ),
    foundCount: await backend.librarySearchCount(text),
    related: overview.related.map(({ title }) => title),
    reading: (
      await backend.categorySeries(reading, null, NEWEST_FIRST)
    ).series.map(({ title }) => title),
    readingCount: await backend.categorySeriesCount(
      reading,
      NEWEST_FIRST.filter,
    ),
  };
}

test.each(HIDING_WAYS)(
  "leaves Series 07 out of every read while $way, as the default sample leaves out its 18+ series",
  async ({ hide }) => {
    const backend = designs();
    await showAdult(backend);
    const before = await whatIsShown(backend);

    await hide(backend);
    const hidden = await whatIsShown(backend);

    const holdsSeven = (titles: readonly string[]) =>
      titles.includes("Sample Series 07");
    expect(Object.values(before).filter(Array.isArray).every(holdsSeven)).toBe(
      false,
    );
    expect(holdsSeven(before.listed)).toBe(true);
    expect(holdsSeven(before.started)).toBe(true);
    expect(holdsSeven(before.historySeries)).toBe(true);
    expect(holdsSeven(before.found)).toBe(true);
    expect(holdsSeven(before.related)).toBe(true);
    expect(holdsSeven(before.reading)).toBe(true);
    expect(holdsSeven(before.history.map(([title]) => String(title)))).toBe(
      true,
    );
    expect(holdsSeven(hidden.listed)).toBe(false);
    expect(holdsSeven(hidden.started)).toBe(false);
    expect(holdsSeven(hidden.historySeries)).toBe(false);
    expect(holdsSeven(hidden.found)).toBe(false);
    expect(holdsSeven(hidden.related)).toBe(false);
    expect(holdsSeven(hidden.reading)).toBe(false);
    expect(holdsSeven(hidden.history.map(([title]) => String(title)))).toBe(
      false,
    );
    expect(hidden.count).toBe(before.count - 1);
    expect(hidden.foundCount).toBe(before.foundCount - 1);
    expect(hidden.readingCount).toBe(before.readingCount - 1);
  },
);

test("opens the reader at Volume 3, page 14 of 192, with Volume 4 next", async () => {
  const backend = designs();
  const [, , third] = await booksOf(backend, 4);
  if (third === undefined) {
    throw new Error("Series 04 has no third volume");
  }

  const opened = await backend.openBook(third.id, []);

  expect(opened.title).toBe("Volume 3");
  expect(opened.startPage).toBe(13);
  expect(opened.pages).toHaveLength(192);
  expect(opened.previous?.title).toBe("Volume 2");
  expect(opened.next?.title).toBe("Volume 4");
});

test("sorts the series into the designs' categories", async () => {
  const backend = designs();
  const categories = await backend.libraryCategories();
  const named = (name: string) =>
    categories.find((category) => category.name === name)?.id ?? "";
  const titlesIn = async (name: string) =>
    (await backend.categorySeries(named(name), null, NEWEST_FIRST)).series
      .map(({ title }) => title)
      .toSorted();

  expect(categories.map(({ name }) => name).slice(0, 4)).toEqual([
    "Reading",
    "Manga",
    "Comics",
    "Plan to read",
  ]);
  expect(await titlesIn("Reading")).toEqual([
    "Sample Series 04",
    "Sample Series 06",
  ]);
  expect(await titlesIn("Manga")).toEqual([
    "Sample Series 01",
    "Sample Series 03",
    "Sample Series 08",
    "Sample Series 11",
  ]);
  expect(await titlesIn("Plan to read")).toEqual(["Sample Series 10"]);
});

test("links the folders the designs' Settings name", async () => {
  const { folders } = await backendFor(
    "?content=designs&platform=android",
  ).libraryFolders(null);

  expect(folders.map(({ name, location }) => [name, location])).toEqual([
    ["Omnileaf", "Internal storage › Documents › Omnileaf"],
    ["Comics", "Internal storage › Comics"],
  ]);
});
