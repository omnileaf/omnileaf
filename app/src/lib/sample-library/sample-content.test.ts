import { expect, test, vi } from "vitest";

import type { LibraryListing } from "#lib/ipc/bindings.ts";
import type { FakeBackend } from "#lib/ipc/fake-backend.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";

import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import { LONG_TITLE, sampleBookId, sampleSeriesId } from "./sample-library.ts";

async function listedBy(
  backend: Pick<FakeBackend, "librarySearch">,
  search: Parameters<FakeBackend["librarySearch"]>[1],
) {
  const page = await backend.librarySearch(null, search, "reasons");
  return { ...page, series: page.series.map((found) => found.series) };
}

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

const LIBRARY_ORDER = [1, 4, 2, 7, 3, 5, 6, 8, 9, 10, 11, 12];

test("draws the twelve series of the designs' Library, in their order", async () => {
  const backend = designs();
  const shown = await tiles(backend);

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(12);
  expect(shown.map(({ title }) => title)).toEqual(
    LIBRARY_ORDER.map(
      (number) => `Sample Series ${String(number).padStart(2, "0")}`,
    ),
  );
  expect(shown.map(({ bookCount }) => bookCount)).toEqual([
    3, 8, 5, 3, 22, 1, 9, 4, 14, 2, 6, 30,
  ]);
  expect(shown.map(({ unreadCount }) => unreadCount)).toEqual([
    3, 6, 0, 1, 22, 0, 2, 4, 0, 2, 6, 30,
  ]);
});

test("tells each series' language as the designs' Library does", async () => {
  const shown = await tiles(designs());

  expect(shown.map(({ language }) => language)).toEqual([
    "ja",
    "ja",
    "en",
    "fr",
    "ja",
    null,
    "en",
    "ja",
    "en",
    "de",
    "ja",
    "en",
  ]);
});

test("offers Continue on the series the designs have partly read, and no others", async () => {
  const shown = await tiles(designs());

  expect(shown.map(({ continuesFrom }) => continuesFrom !== null)).toEqual([
    false,
    true,
    false,
    true,
    true,
    false,
    true,
    false,
    false,
    true,
    false,
    false,
  ]);
});

test("draws Series 05 as a one-shot", async () => {
  const [, , , , , one] = await tiles(designs());

  expect(one?.title).toBe("Sample Series 05");
  expect(one?.bookCount).toBe(1);
  expect(one?.volumeCount).toBe(0);
});

test("opens Series 07 on Volume 2, page 41, with one book unread", async () => {
  const backend = designs();
  const books = await booksOf(backend, 7);

  expect(books.map(({ title }) => title)).toEqual([
    "Volume 1",
    "Volume 2",
    "Volume 3",
  ]);
  expect(books.filter(({ reading }) => reading.state !== "read")).toHaveLength(
    1,
  );
  expect(books[1]?.reading).toEqual({ state: "started", page: 41 });
});

test("marks Series 07 and 08 as the 18+ series, shown until 18+ content is set to hide them", async () => {
  const backend = designs();
  const adultTitles = async () =>
    (await tiles(backend))
      .filter(({ isAdult }) => isAdult)
      .map(({ title }) => title);

  expect((await backend.libraryAdultContent()).treatment).toBe("show");
  expect(await adultTitles()).toEqual(["Sample Series 07", "Sample Series 08"]);

  await hideAdult(backend);

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(10);
});

test("opens Sample Series 04 with the eight books the designs draw, Volume 5 unread", async () => {
  const books = await booksOf(designs(), 4);

  expect(books.map(({ title }) => title)).toEqual(
    Array.from({ length: 8 }, (_, index) => `Volume ${String(index + 1)}`),
  );
  expect(books.map(({ reading }) => reading.state)).toEqual([
    "read",
    "read",
    "started",
    "notStarted",
    "notStarted",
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

async function hideAdult(backend: FakeBackend): Promise<void> {
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: true,
  });
}

test("lists the reads the designs' History draws, newest first, leaving out the 18+ series under Hide", async () => {
  const backend = designs();

  expect(await historyReads(backend)).toEqual(HISTORY_READS);

  await hideAdult(backend);

  expect(await historyReads(backend)).toEqual(
    HISTORY_READS.filter(([title]) => title !== "Sample Series 07"),
  );
});

test("places the first four reads of the designs' History at the clock times it draws, today and yesterday", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 9, 23, 30));
  try {
    const { entries } = await designs().readingHistory(null, {
      kind: "books",
      matching: "",
    });
    const clock = entries.map(({ startedAtMs }) => {
      const when = new Date(startedAtMs);
      return [
        new Date(2026, 11, 9).getDate() - when.getDate(),
        `${String(when.getHours())}:${String(when.getMinutes()).padStart(2, "0")}`,
      ];
    });

    expect(clock.slice(0, 4)).toEqual([
      [0, "21:40"],
      [0, "8:12"],
      [1, "22:05"],
      [1, "19:30"],
    ]);
    expect(entries.map(({ startedAtMs }) => startedAtMs)).toEqual(
      entries.map(({ startedAtMs }) => startedAtMs).toSorted((a, b) => b - a),
    );
  } finally {
    vi.useRealTimers();
  }
});

test("never dates a read of the designs' History after now, so an early clock shows the time it is", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 9, 7, 0));
  try {
    const { entries } = await designs().readingHistory(null, {
      kind: "books",
      matching: "",
    });

    expect(entries.every(({ startedAtMs }) => startedAtMs <= Date.now())).toBe(
      true,
    );
  } finally {
    vi.useRealTimers();
  }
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
    found: (await listedBy(backend, text)).series.map(({ title }) => title),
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
    expect(hidden.count).toBe(before.count - 2);
    expect(hidden.foundCount).toBe(before.foundCount - 2);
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

const NAMED = (numbers: readonly number[]) =>
  numbers.map((number) => `Sample Series ${String(number).padStart(2, "0")}`);

test("offers the four categories the designs' Settings draw, holding the series the designs group", async () => {
  const backend = designs();
  const categories = await backend.libraryCategories();
  const named = (name: string) =>
    categories.find((category) => category.name === name)?.id ?? "";
  const titlesIn = async (name: string) =>
    (await backend.categorySeries(named(name), null, NEWEST_FIRST)).series
      .map(({ title }) => title)
      .toSorted();

  expect(categories.map(({ name }) => name)).toEqual([
    "Reading",
    "Manga",
    "Comics",
    "Plan to read",
  ]);
  expect(await titlesIn("Reading")).toEqual(NAMED([4, 6, 7]));
  expect(await titlesIn("Manga")).toEqual(NAMED([1, 3, 8, 11]));
  expect(await titlesIn("Comics")).toEqual(NAMED([2, 9]));
  expect(await titlesIn("Plan to read")).toEqual(NAMED([10]));
  expect(
    (await backend.categorylessSeries(null, NEWEST_FIRST)).series.map(
      ({ title }) => title,
    ),
  ).toEqual(NAMED([5, 12]));
});

test("links the three folders the designs' Settings name, each holding its series", async () => {
  const backend = backendFor("?content=designs&platform=android");
  const { folders } = await backend.libraryFolders(null);

  expect(folders.map(({ name, location }) => [name, location])).toEqual([
    ["Omnileaf", "Internal storage › Documents › Omnileaf"],
    ["Manga", "SD card › Manga"],
    ["Comics", "Internal storage › Comics"],
    ["Books", "Internal storage › Books"],
  ]);
  const linked = folders.filter(({ kind }) => kind === "linked");
  const held = await Promise.all(
    linked.map(async ({ id }) =>
      (await backend.folderSeries(id, null, NEWEST_FIRST)).series
        .map(({ title }) => title)
        .toSorted(),
    ),
  );
  expect(held).toEqual([
    NAMED([1, 3, 8, 11, 12]),
    NAMED([2, 4, 6, 7, 9]),
    NAMED([5, 10]),
  ]);
  expect(
    await backend.folderSeriesCounts(
      linked.map(({ id }) => id),
      NEWEST_FIRST.filter,
    ),
  ).toEqual([5, 5, 2]);
  expect(
    (await backend.folderGroups(null)).groups.map((group) => [
      group.folderName,
      group.seriesCount,
    ]),
  ).toEqual([
    ["Manga", 5],
    ["Comics", 5],
    ["Books", 2],
  ]);
});

test("names Series 04's parent folder Comics, and each other series' folder for where it lives", async () => {
  const backend = designs();

  expect((await backend.seriesOverview(sampleSeriesId(4))).folder).toBe(
    "Comics",
  );
  expect((await backend.seriesOverview(sampleSeriesId(1))).folder).toBe(
    "Manga",
  );
  expect((await backend.seriesOverview(sampleSeriesId(5))).folder).toBe(
    "Books",
  );
});

test("holds fourteen tags, three of them on the series the label sheet is opened for", async () => {
  const backend = designs();
  const counts = new Map(
    (await backend.libraryTags()).map(({ name, seriesCount }) => [
      name,
      seriesCount,
    ]),
  );

  expect(counts.size).toBe(14);
  for (const name of [
    "Slice of life",
    "Seinen",
    "Sea",
    "Letters",
    "Mystery",
    "Romance",
    "Sports",
  ]) {
    expect(counts.has(name)).toBe(true);
  }
  expect(counts.get("Sea")).toBe(3);
  expect(counts.get("Seinen")).toBe(2);
});

test("lists the tags in the order the designs' Manage tags draws them, Series 04's four first", async () => {
  const backend = designs();
  const names = (await backend.libraryTags()).map(({ name }) => name);

  expect(names.slice(0, 7)).toEqual([
    "Slice of life",
    "Seinen",
    "Sea",
    "Letters",
    "Mystery",
    "Romance",
    "Sports",
  ]);
  expect((await backend.seriesOverview(sampleSeriesId(1))).tags).toEqual([]);
});

test("leaves Series 02 and 07 out of the library while the Comics folder is missing", async () => {
  const backend = backendFor("?content=designs&missing=folder");

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(10);
  expect((await tiles(backend)).map(({ title }) => title)).toEqual(
    NAMED([1, 4, 3, 5, 6, 8, 9, 10, 11, 12]),
  );
  const [entry] = (await backend.libraryFolders(null)).folders.filter(
    ({ isAvailable }) => !isAvailable,
  );
  expect(entry?.name).toBe("Comics");
});

test("names the unsupported file Extras.cbr only while the sixth volume is unsupported", async () => {
  const titles = async (search: string) =>
    (await booksOf(backendFor(`?content=designs${search}`), 4)).map(
      ({ title }) => title,
    );
  const unsupported = backendFor("?content=designs&volume6=unsupported");

  expect((await titles("&volume6=unsupported"))[5]).toBe("Extras");
  expect(await unsupported.bookFile(sampleBookId(4, 6))).toEqual({
    name: "Extras.cbr",
    fileType: "cbr",
  });
  expect((await titles(""))[5]).toBe("Volume 6");
  expect((await titles("&volume6=damaged"))[5]).toBe("Volume 6");
});

test("answers the harbour search with the designs' content as the ordinary sample's state does", async () => {
  const backend = backendFor("?content=designs&search=harbour");
  const found = await listedBy(backend, {
    text: "harbour",
    filter: NEWEST_FIRST.filter,
  });

  expect(found.series.map(({ title }) => title)).toEqual(
    expect.arrayContaining(["Sample Series 01", "The Harbour Letters"]),
  );
  expect(found.series.map(({ title }) => title)).not.toContain(LONG_TITLE);
});
