import { expect, test, vi } from "vitest";

import type { LibraryListing } from "#lib/ipc/bindings.ts";
import type { FakeBackend } from "#lib/ipc/fake-backend.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
import { rolesWording } from "#lib/series/creator-role.ts";
import { numberedNames } from "#lib/series-sections/book-number-words.ts";

import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import { CONTENT_KINDS } from "./sample-content.ts";
import {
  LONG_TITLE,
  STRIP_CHAPTERS,
  STRIP_SERIES_NUMBER,
  sampleBookId,
  sampleSeriesId,
} from "./sample-library.ts";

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

function backendFor(content: string, more = "") {
  return sampleBackend(
    scenarioFrom(new URLSearchParams(`?content=${content}${more}`)),
    { emit: () => undefined },
  );
}

async function tiles(backend: FakeBackend) {
  const found: Awaited<ReturnType<FakeBackend["librarySeries"]>>["series"] = [];
  let after: string | null = null;
  do {
    const page = await backend.librarySeries(after, NEWEST_FIRST);
    found.push(...page.series);
    after = page.next;
  } while (after !== null);
  return found;
}

async function booksOf(backend: FakeBackend, series: number) {
  const books: Awaited<ReturnType<FakeBackend["seriesBooks"]>>["books"] = [];
  let after: string | null = null;
  do {
    const page = await backend.seriesBooks(
      sampleSeriesId(series),
      ALL_BOOKS,
      after,
    );
    books.push(...page.books);
    after = page.next;
  } while (after !== null);
  return books;
}

const NUMBERED = (number: number) =>
  `Sample Series ${String(number).padStart(2, "0")}`;

async function tilesApartFrom(
  kind: string,
  changed: readonly number[],
): Promise<{ same: boolean; differing: string[] }> {
  const [base, variant] = await Promise.all([
    tiles(backendFor("designs")),
    tiles(backendFor(kind)),
  ]);
  const idsChanged = new Set(changed.map(sampleSeriesId));
  const keep = (list: typeof base) =>
    list.filter(({ id }) => !idsChanged.has(id));
  const differing = keep(variant)
    .filter(
      (tile) =>
        JSON.stringify(tile) !==
        JSON.stringify(base.find(({ id }) => id === tile.id)),
    )
    .map(({ title }) => title);
  return {
    same:
      JSON.stringify(keep(variant).map(({ id }) => id)) ===
      JSON.stringify(keep(base).map(({ id }) => id)),
    differing,
  };
}

test("offers the ordinary sample, the designs and the designs' named variants, and falls back to the sample for any other name", async () => {
  expect(CONTENT_KINDS).toEqual([
    "sample",
    "designs",
    "designs-chapters",
    "designs-tabs",
    "designs-all-read",
    "designs-empty-series",
    "designs-right-to-left",
    "designs-200-chapters",
    "designs-long-title",
    "designs-128-series",
    "designs-webtoon",
    "designs-long-text",
    "designs-edit-details",
    "designs-not-connected",
    "designs-long-title-library",
    "designs-cover-near-white",
    "designs-cover-near-black",
    "designs-cover-red",
    "designs-one-category",
    "designs-one-series",
    "designs-empty-category",
    "designs-no-related",
    "designs-volume-gaps",
    "designs-long-title-history",
    "designs-grouped-history",
    "designs-split-series",
    "designs-not-connected-search",
    "designs-first-launch",
    "designs-long-home-path",
    "designs-strip",
    "designs-first-launch-unreadable",
    "designs-settings-folders",
    "designs-no-downloads",
    "designs-reader-problems",
    "designs-tabs-volume-10",
    "designs-volume-5-started",
    "designs-harbour-search",
    "designs-more-categories",
    "designs-edit-details-two-people",
    "designs-chapter-not-connected",
    "designs-file-named",
    "designs-backups",
    "designs-backups-hidden",
  ]);
  const unknown = backendFor("designs-sideways");

  expect(await unknown.librarySeriesCount(NEWEST_FIRST.filter)).toBe(21);
});

test("draws Series 04's chapters after its eight volumes in the chapters variant, and nothing else differently", async () => {
  const backend = backendFor("designs-chapters");
  const books = await booksOf(backend, 4);
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const [tile] = (await tiles(backend)).filter(
    ({ title }) => title === NUMBERED(4),
  );

  expect(books).toHaveLength(14);
  expect(books.slice(0, 8).map(({ title }) => title)).toEqual(
    Array.from({ length: 8 }, (_, index) => `Volume ${String(index + 1)}`),
  );
  expect(books.slice(8).map(({ title }) => title)).toEqual(
    [97, 98, 99, 100, 101, 102].map((number) => `Chapter ${String(number)}`),
  );
  expect(tile?.volumeCount).toBe(8);
  expect(tile?.chapterCount).toBe(6);
  expect(overview.sections.map(({ section }) => section)).toEqual([
    "volumes",
    "chapters",
  ]);
  expect(await tilesApartFrom("designs-chapters", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("draws Series 04 under tabs in the tabs variant: twelve volumes, six chapters and two specials", async () => {
  const backend = backendFor("designs-tabs");
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const books = await booksOf(backend, 4);
  const [tile] = (await tiles(backend)).filter(
    ({ title }) => title === NUMBERED(4),
  );

  expect(overview.sections).toEqual([
    { section: "volumes", bookCount: 19, readCount: 11 },
    { section: "chapters", bookCount: 6, readCount: 2 },
    { section: "specials", bookCount: 2, readCount: 0 },
  ]);
  expect(overview.volumesRead).toEqual({ volumes: 12, read: 9 });
  expect(tile?.volumeCount).toBe(12);
  expect(tile?.chapterCount).toBe(6);
  expect(overview.year).toBe(2019);
  expect(overview.folder).toBe("Comics");
  expect(books.map(({ title }) => title).slice(2, 4)).toEqual([
    "Volume 3 · Chapter 17",
    "Volume 3 · Chapter 18",
  ]);
  const started = books.filter(({ reading }) => reading.state === "started");
  expect(
    started.map(({ title, reading }) => [
      title,
      reading.state === "started" ? reading.page : 0,
    ]),
  ).toEqual([
    ["Volume 3 · Chapter 19", 6],
    ["Volume 10", 42],
    ["Chapter 99", 9],
  ]);
  expect(books.filter(({ isNew }) => isNew).map(({ title }) => title)).toEqual([
    "Volume 12",
    "Chapter 101",
    "Chapter 102",
  ]);
  expect(await tilesApartFrom("designs-tabs", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("reads every book of Series 04, two of them bookmarked, in the all-read variant", async () => {
  const backend = backendFor("designs-all-read");
  const books = await booksOf(backend, 4);

  expect(books).toHaveLength(8);
  expect(books.every(({ reading }) => reading.state === "read")).toBe(true);
  expect(books.filter(({ isBookmarked }) => isBookmarked)).toHaveLength(2);
  expect((await backend.seriesOverview(sampleSeriesId(4))).upNext).toBeNull();
  expect(await tilesApartFrom("designs-all-read", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("leaves Series 04 with no books and no cover in the empty-series variant", async () => {
  const backend = backendFor("designs-empty-series");
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const [tile] = (await tiles(backend)).filter(
    ({ title }) => title === NUMBERED(4),
  );

  expect(await booksOf(backend, 4)).toEqual([]);
  expect(overview.cover).toBeNull();
  expect(overview.bookCount).toBe(0);
  expect(overview.folder).toBe("Comics");
  expect(tile?.cover).toBeNull();
  expect(tile?.bookCount).toBe(0);
  expect(await tilesApartFrom("designs-empty-series", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("opens Volume 3 of Series 04 from right to left in the right-to-left variant", async () => {
  const backend = backendFor("designs-right-to-left");
  const [, , third] = await booksOf(backend, 4);
  const baseThird = (await booksOf(backendFor("designs"), 4))[2];

  expect(third?.reading).toEqual({ state: "started", page: 14 });
  expect((await backend.openBook(third?.id ?? "", [])).readingDirection).toBe(
    "rightToLeft",
  );
  expect(
    (await backendFor("designs").openBook(baseThird?.id ?? "", []))
      .readingDirection,
  ).toBeNull();
  expect(await tilesApartFrom("designs-right-to-left", [])).toEqual({
    same: true,
    differing: [],
  });
});

test("gives Series 11 two hundred chapters, the 148th at page 9 of 24, in the 200-chapters variant", async () => {
  const backend = backendFor("designs-200-chapters");
  const books = await booksOf(backend, 11);

  expect(books).toHaveLength(200);
  expect(books[146]?.reading).toEqual({ state: "read" });
  expect(books[147]).toMatchObject({
    title: "Chapter 148 · The Harbour Gate at Night",
    pageCount: 24,
    reading: { state: "started", page: 9 },
  });
  expect(books[148]?.reading).toEqual({ state: "notStarted" });
  expect(books[142]?.title).toBe("Chapter 143");
  expect(books[143]?.title).toBe("Chapter 144 · The Night Ferry");
  expect(books[153]?.title).toBe("Chapter 154 · The Second Letter");
  expect(books[154]?.title).toBe("Chapter 155");
  expect(
    books.flatMap(({ isBookmarked }, index) => (isBookmarked ? [index] : [])),
  ).toEqual([145]);
  expect(await tilesApartFrom("designs-200-chapters", [11])).toEqual({
    same: true,
    differing: [],
  });
});

test("lists the long-titled series fourth, with eight books, and credits Author A to three series, in the long-title variant", async () => {
  const backend = backendFor("designs-long-title");
  const shown = await tiles(backend);
  const books = await booksOf(backend, 19);
  const overview = await backend.seriesOverview(sampleSeriesId(19));

  expect(shown.map(({ title }) => title)).toEqual([
    NUMBERED(1),
    NUMBERED(4),
    NUMBERED(2),
    LONG_TITLE,
    NUMBERED(3),
    NUMBERED(5),
    NUMBERED(6),
    NUMBERED(8),
    NUMBERED(9),
    NUMBERED(10),
    NUMBERED(11),
    NUMBERED(12),
  ]);
  expect(books).toHaveLength(8);
  expect(books.slice(0, 2).map(({ reading }) => reading.state)).toEqual([
    "read",
    "read",
  ]);
  expect(books[2]).toMatchObject({
    title: "Volume 3 · Letters from Across the Northern Sea",
    pageCount: 192,
    reading: { state: "started", page: 14 },
  });
  expect(books[3]?.pageCount).toBe(184);
  expect(books.filter(({ isBookmarked }) => isBookmarked)).toHaveLength(2);
  expect(overview.tags).toEqual(["Slice of life", "Sea", "Letters"]);
  expect(overview.format).toBe("Light novel");
  expect(overview.folder).toBe("Comics");
  const writers = await backend.libraryWriters(null);
  expect(
    writers.writers.find(({ name }) => name === "Author A")?.seriesCount,
  ).toBe(3);
  expect(
    overview.creators.map(({ name, seriesCount }) => [name, seriesCount]),
  ).toEqual([
    ["Author A", 3],
    ["Author B", 2],
    ["Author C", 1],
    ["Author D", 2],
  ]);
});

test("lists 128 series, two of them 18+, in categories, tags and folders of the sizes the designs name, in the 128-series variant", async () => {
  const backend = backendFor("designs-128-series");
  const shown = await tiles(backend);
  const categories = await backend.libraryCategories();
  const counted = async (name: string) =>
    backend.categorySeriesCount(
      categories.find((category) => category.name === name)?.id ?? "",
      NEWEST_FIRST.filter,
    );

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(128);
  expect(shown).toHaveLength(128);
  expect(shown.filter(({ isAdult }) => isAdult)).toHaveLength(2);
  expect(shown.slice(0, 12).map(({ title }) => title)).toEqual(
    [1, 4, 2, 7, 3, 5, 6, 8, 9, 10, 11, 12].map(NUMBERED),
  );
  expect([
    await counted("Reading"),
    await counted("Manga"),
    await counted("Comics"),
    await counted("Plan to read"),
  ]).toEqual([6, 64, 41, 12]);
  const tags = new Map(
    (await backend.libraryTags()).map(({ name, seriesCount }) => [
      name,
      seriesCount,
    ]),
  );
  expect(tags.size).toBe(14);
  expect(
    [
      "Slice of life",
      "Seinen",
      "Sea",
      "Letters",
      "Mystery",
      "Romance",
      "Sports",
    ].map((name) => tags.get(name)),
  ).toEqual([12, 7, 3, 2, 9, 5, 4]);
  const { folders } = await backend.libraryFolders(null);
  expect(folders.filter(({ kind }) => kind === "linked")).toHaveLength(3);
  await backend.setScreenshotMode(true);
  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(126);
});

test("counts 24 unread Japanese series (none started) among the 128, and the base's three among the twelve", async () => {
  const unreadJapanese: LibraryListing["filter"] = {
    ...NEWEST_FIRST.filter,
    started: "hide",
    languages: ["ja"],
  };

  expect(
    await backendFor("designs-128-series").librarySeriesCount(unreadJapanese),
  ).toBe(24);
  expect(await backendFor("designs").librarySeriesCount(unreadJapanese)).toBe(
    3,
  );
});

test("holds 41 series, 02 and 07 among them, in the missing Comics folder of the 128-series variant", async () => {
  const backend = backendFor("designs-128-series", "&missing=folder");

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(128 - 41);
  const titles = (await tiles(backend)).map(({ title }) => title);
  expect(titles).not.toContain(NUMBERED(2));
  expect(titles).not.toContain(NUMBERED(7));
});

test("groups the series by creator and badges them as the designs do in the webtoon variant", async () => {
  const backend = backendFor("designs-webtoon");
  const shown = await tiles(backend);
  const unread = Object.fromEntries(
    shown.map(({ title, unreadCount }) => [title, unreadCount]),
  );
  const writers = await backend.libraryWriters(null);
  const byWriter = async (name: string) =>
    (await backend.writerSeries(name, null, NEWEST_FIRST)).series
      .map(({ title }) => title)
      .toSorted();

  expect(unread).toMatchObject({
    [NUMBERED(4)]: 9,
    [NUMBERED(7)]: 5,
    [NUMBERED(1)]: 3,
    [NUMBERED(3)]: 22,
    [NUMBERED(6)]: 2,
    [NUMBERED(8)]: 1,
  });
  expect(writers.writers.map(({ name }) => name)).toEqual([
    "Author A",
    "Author B",
  ]);
  expect(await byWriter("Author A")).toEqual([1, 4, 7].map(NUMBERED));
  expect(await byWriter("Author B")).toEqual([2, 5].map(NUMBERED));
  expect(
    (await backend.writerlessSeries(null, NEWEST_FIRST)).series.map(
      ({ title }) => title,
    ),
  ).toEqual([3, 6, 8, 9, 10, 11, 12].map(NUMBERED));
});

test("makes Series 07 a webtoon of 142 chapters and Series 02 five volumes in the webtoon variant", async () => {
  const backend = backendFor("designs-webtoon");
  const seven = await booksOf(backend, 7);
  const two = await booksOf(backend, 2);
  const overview = await backend.seriesOverview(sampleSeriesId(7));

  expect(seven).toHaveLength(142);
  expect(overview.format).toBe("Webtoon");
  expect(seven[136]?.reading.state).toBe("read");
  expect(seven[137]?.reading.state).toBe("started");
  expect(seven[140]?.isNew).toBe(true);
  expect(seven[141]?.isNew).toBe(true);
  expect(
    [seven[136], seven[137], seven[138]].map((chapter) => chapter?.pageCount),
  ).toEqual([64, 64, 58]);
  expect(two.map(({ reading }) => reading.state)).toEqual([
    "read",
    "read",
    "started",
    "notStarted",
    "notStarted",
  ]);
  expect(two[2]).toMatchObject({ pageCount: 190 });
  expect(two[2]?.reading).toEqual({ state: "started", page: 42 });
});

test("titles the first three series with long names, and gives the report two hundred lines, in the long-text variant", async () => {
  const backend = backendFor("designs-long-text");
  const shown = await tiles(backend);
  const [first, second, third] = shown;

  expect(first?.title.startsWith("The Lighthouse Keeper’s Apprentice")).toBe(
    true,
  );
  expect(second?.title.startsWith("A Very Long Series Title")).toBe(true);
  expect(third?.title.startsWith("Sample Series With a Subtitle:")).toBe(true);
  expect(shown.slice(0, 3).every(({ title }) => title.length > 50)).toBe(true);
  expect((await backend.problemReport()).log).toHaveLength(200);
  expect((await backendFor("designs").problemReport()).log.length).toBeLessThan(
    10,
  );
  expect(await tilesApartFrom("designs-long-text", [1, 4, 2])).toEqual({
    same: true,
    differing: [],
  });
});

test("draws the long-titled series as three books with one unread, yellow, in the library variant of the long title", async () => {
  const backend = backendFor("designs-long-title-library");
  const shown = await tiles(backend);
  const tile = shown.find(({ title }) => title === LONG_TITLE);
  const long = backendFor("designs-long-title");

  expect(shown.map(({ title }) => title).slice(0, 4)).toEqual([
    NUMBERED(1),
    NUMBERED(4),
    NUMBERED(2),
    LONG_TITLE,
  ]);
  expect(tile).toMatchObject({ bookCount: 3, unreadCount: 1 });
  expect(await booksOf(backend, 19)).toHaveLength(3);
  expect((await backend.seriesOverview(sampleSeriesId(19))).tags).toEqual([
    "Slice of life",
    "Sea",
    "Letters",
  ]);
  expect(shown.filter(({ isAdult }) => isAdult)).toHaveLength(0);
  expect(await booksOf(long, 19)).toHaveLength(8);
  const otherTiles = async (backend: FakeBackend) =>
    (await tiles(backend)).filter(({ title }) => title !== LONG_TITLE);
  expect(await otherTiles(backend)).toEqual(await otherTiles(long));
});

test("holds Series 04 and 02, not 07, in the missing folder, and leaves everything else as the base has it, in the not-connected variant", async () => {
  const backend = backendFor("designs-not-connected", "&missing=folder");
  const connection = async (series: number) =>
    (await backend.seriesOverview(sampleSeriesId(series))).connection.kind;
  const four = await backend.seriesOverview(sampleSeriesId(4));

  expect(await connection(4)).toBe("notConnected");
  expect(await connection(2)).toBe("notConnected");
  expect(await connection(7)).toBe("connected");
  expect(await connection(1)).toBe("connected");
  expect(four.upNext).not.toBeNull();
  expect(four.readCount).toBe(2);
  expect(four.bookCount).toBe(8);
  const titles = (await tiles(backend)).map(({ title }) => title);
  expect(titles).not.toContain(NUMBERED(4));
  expect(titles).not.toContain(NUMBERED(2));
  expect(titles).toContain(NUMBERED(7));
  expect(await tilesApartFrom("designs-not-connected", [])).toEqual({
    same: true,
    differing: [],
  });
});

test("gives the edit-details variant's first eight people the roles its long frame draws", async () => {
  const backend = backendFor("designs-edit-details", "&details=file");
  const { people } = await backend.seriesDetails(sampleSeriesId(4));

  expect(
    people.fromFile
      .slice(0, 8)
      .map(({ name, roles }) => [rolesWording(roles), name]),
  ).toEqual([
    ["Story", "Author A"],
    ["Art", "Author C"],
    ["Colours", "Author D"],
    ["Letters", "Author E"],
    ["Cover", "Author F"],
    ["Translation", "Author G"],
    ["Story", "Author H"],
    ["Editing", "Author J"],
  ]);
});

test("keeps the file's own summary and twelve people under the long title edited over it, in the edit-details variant", async () => {
  const backend = backendFor("designs-edit-details", "&details=file");
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const details = await backend.seriesDetails(sampleSeriesId(4));
  const summary =
    "A lighthouse keeper’s apprentice spends every winter writing letters to a sister across the northern sea.";

  expect(overview.title).toBe(LONG_TITLE);
  expect(overview.creators).toHaveLength(12);
  expect(overview.tags).toEqual(["Seinen", "Sea", "Slice of life"]);
  expect(details.title).toEqual({
    fromFile: "Sample Series 04 (2019 edition)",
    source: "files",
    edited: LONG_TITLE,
  });
  expect(details.people.fromFile).toHaveLength(12);
  expect(details.people.edited).toBeNull();
  expect(details.summary).toEqual({ fromFile: summary, edited: null });
  expect(details.tags.fromFile).toEqual(["Seinen", "Sea"]);
  expect(overview.summary).toBe(summary);
  expect(await tilesApartFrom("designs-edit-details", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test.each([
  ["designs-cover-near-white", 6],
  ["designs-cover-near-black", 7],
  ["designs-cover-red", 8],
])(
  "gives only Series 04 a cover of another tone in the %s variant",
  async (kind, art) => {
    const backend = backendFor(kind);
    const [tile] = (await tiles(backend)).filter(
      ({ title }) => title === NUMBERED(4),
    );

    expect(tile?.cover).toBe(`covers/4-${String(art)}`);
    expect(await tilesApartFrom(kind, [4])).toEqual({
      same: true,
      differing: [],
    });
  },
);

test("keeps every tile in the designs' mid-tone covers in the base", async () => {
  const covers = (await tiles(backendFor("designs"))).map(({ cover }) => cover);

  expect(covers.every((cover) => /-[1-5]$/u.test(cover ?? ""))).toBe(true);
});

test("lists one category and the whole library of twelve in the one-category variant", async () => {
  const backend = backendFor("designs-one-category");
  const base = backendFor("designs");

  expect((await backend.libraryCategories()).map(({ name }) => name)).toEqual([
    "Reading",
  ]);
  expect((await base.libraryCategories()).length).toBeGreaterThan(1);
  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(12);
});

test("lists one series, in one category, with nothing related to it, in the one-series variant", async () => {
  const backend = backendFor("designs-one-series");

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(1);
  expect((await backend.libraryCategories()).map(({ name }) => name)).toEqual([
    "Reading",
  ]);
  expect((await tiles(backend)).map(({ title }) => title)).toEqual([
    NUMBERED(4),
  ]);
  expect((await backend.seriesOverview(sampleSeriesId(4))).related).toEqual([]);
});

test("keeps the four categories and leaves Reading holding nothing in the empty-category variant", async () => {
  const backend = backendFor("designs-empty-category");
  const categories = await backend.libraryCategories();
  const reading = categories.find(({ name }) => name === "Reading");
  const manga = categories.find(({ name }) => name === "Manga");

  expect(categories.map(({ name }) => name)).toEqual([
    "Reading",
    "Manga",
    "Comics",
    "Plan to read",
  ]);
  expect(
    await backend.categorySeriesCount(reading?.id ?? "", NEWEST_FIRST.filter),
  ).toBe(0);
  expect(
    await backend.categorySeriesCount(manga?.id ?? "", NEWEST_FIRST.filter),
  ).toBe(4);
});

test("shares no tag or writer with another series, and lists nothing related, in the no-related variant", async () => {
  const backend = backendFor("designs-no-related");
  const four = await backend.seriesOverview(sampleSeriesId(4));
  const others = [];
  for (const number of [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12]) {
    others.push(await backend.seriesOverview(sampleSeriesId(number)));
  }

  expect(four.related).toEqual([]);
  expect(four.tags).toEqual(["Lighthouse"]);
  expect(
    four.creators.map(({ name, seriesCount }) => [name, seriesCount]),
  ).toEqual([["Author Z", 1]]);
  expect(others.flatMap(({ tags }) => tags)).not.toContain("Lighthouse");
  expect(
    others.flatMap(({ creators }) => creators.map(({ name }) => name)),
  ).not.toContain("Author Z");
  expect(await tilesApartFrom("designs-no-related", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("skips Volume 5 and Volume 6 among Series 04's twelve volumes in the volume-gaps variant", async () => {
  const backend = backendFor("designs-volume-gaps");
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const volumes = (await booksOf(backend, 4)).filter(({ title }) =>
    /^Volume \d+$/u.test(title),
  );

  expect(volumes.map(({ title }) => title)).toEqual(
    [1, 2, 3, 4, 7, 8, 9, 10, 11, 12].map(
      (number) => `Volume ${String(number)}`,
    ),
  );
  expect(overview.missingVolumes).toEqual([{ first: 5, last: 6 }]);
  expect(
    (await backendFor("designs-tabs").seriesOverview(sampleSeriesId(4)))
      .missingVolumes,
  ).toEqual([]);
});

test("heads History with the long-titled series in the long-title-history variant, and keeps the six entries after it", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 9, 23, 30));
  try {
    await headsHistory();
  } finally {
    vi.useRealTimers();
  }
});

async function headsHistory() {
  const backend = backendFor("designs-long-title-history");
  const base = backendFor("designs-long-title");
  const books = { kind: "books", matching: "" } as const;
  const entries = async (of: FakeBackend) =>
    (await of.readingHistory(null, books)).entries;
  const asked = await entries(backend);

  expect(asked[0]?.seriesTitle).toBe(LONG_TITLE);
  expect(asked[0]?.bookTitle).toBe("Volume 3");
  expect(asked[1]?.seriesTitle).toBe(NUMBERED(7));
  expect(asked.map(({ seriesTitle }) => seriesTitle)).not.toContain(
    NUMBERED(4),
  );
  expect(asked).toHaveLength((await entries(backendFor("designs"))).length);
  expect(
    (await entries(base)).some(({ seriesTitle }) => seriesTitle === LONG_TITLE),
  ).toBe(false);
}

test("reads three volumes of Series 04 today in the grouped-history variant, the last of them unfinished", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 9, 23, 30));
  try {
    const { entries } = await backendFor(
      "designs-grouped-history",
    ).readingHistory(null, { kind: "books", matching: "" });

    expect(
      entries
        .slice(0, 4)
        .map(({ seriesTitle, bookTitle, readTo }) => [
          seriesTitle,
          bookTitle,
          readTo.state,
        ]),
    ).toEqual([
      [NUMBERED(4), "Volume 3", "page"],
      [NUMBERED(4), "Volume 2", "end"],
      [NUMBERED(4), "Volume 1", "end"],
      [NUMBERED(7), "Volume 2", "page"],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

test("marks only Volumes 7 and 8 of Series 04 as not connected in the split-series variant, once a folder is missing", async () => {
  const backend = backendFor(
    "designs-split-series",
    "&missing=drive&volume6=present",
  );
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const books = await booksOf(backend, 4);

  expect(overview.connection).toEqual({
    kind: "partlyConnected",
    booksNotConnected: 2,
  });
  expect(books.map(({ file }) => file.kind)).toEqual([
    "present",
    "present",
    "present",
    "present",
    "present",
    "present",
    "notConnected",
    "notConnected",
  ]);
  expect(await backend.seriesMissingFolder(sampleSeriesId(4))).not.toBeNull();
  expect(await backend.bookMissingFolder(sampleBookId(4, 7))).not.toBeNull();
  expect(await backend.bookMissingFolder(sampleBookId(4, 3))).toBeNull();
  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(12);
  expect(await tilesApartFrom("designs-split-series", [])).toEqual({
    same: true,
    differing: [],
  });
});

test("opens Volume 3 but not Volume 7 of the split series, and says no more of the series than it says of the base without a missing folder", async () => {
  const backend = backendFor(
    "designs-split-series",
    "&missing=drive&volume6=present",
  );

  expect((await backend.openBook(sampleBookId(4, 3), [])).title).toBe(
    "Volume 3",
  );
  expect(() => backend.openBook(sampleBookId(4, 7), [])).toThrow(
    "the book's folder isn't there",
  );
  const unasked = backendFor("designs-split-series", "&volume6=present");
  expect((await unasked.seriesOverview(sampleSeriesId(4))).connection).toEqual({
    kind: "connected",
  });
  expect(
    (await booksOf(unasked, 4)).every(({ file }) => file.kind === "present"),
  ).toBe(true);
});

test("turns up a not-connected series and chapter among the results of a search for harbour, once the missing folder's series are shown anyway", async () => {
  const asked = "&missing=drive&search=harbour&shownmissing=anyway";
  const backend = backendFor("designs-not-connected-search", asked);
  const search = { text: "harbour", filter: NEWEST_FIRST.filter };
  const found = await listedBy(backend, search);
  const chapters = await backend.librarySearchChapters(search, null);

  expect(
    found.series.map(({ title, isConnected }) => [title, isConnected]),
  ).toContainEqual(["The Harbour Letters", false]);
  expect(
    chapters.hits.map(({ seriesTitle, file }) => [seriesTitle, file.kind]),
  ).toEqual(
    expect.arrayContaining([
      [NUMBERED(2), "notConnected"],
      [NUMBERED(4), "present"],
    ]),
  );
});

test("hides the missing folder's series from that search until they are shown, as the base does", async () => {
  const backend = backendFor(
    "designs-not-connected-search",
    "&missing=drive&search=harbour",
  );
  const found = await listedBy(backend, {
    text: "harbour",
    filter: NEWEST_FIRST.filter,
  });

  expect(found.series.map(({ title }) => title)).not.toContain(
    "The Harbour Letters",
  );
});

test("keeps the strip series as the designs' base lacks it, with a thirteenth unread chapter after the saved twelfth, in the strip variant", async () => {
  const strip = await booksOf(backendFor("designs-strip"), STRIP_SERIES_NUMBER);
  const ordinary = await booksOf(backendFor(""), STRIP_SERIES_NUMBER);

  expect(strip).toHaveLength(13);
  expect(strip[10]?.reading).toEqual({ state: "read" });
  expect(strip[11]?.reading).toEqual({ state: "started", page: 41 });
  expect(strip[12]).toMatchObject({
    title: "Chapter 13",
    pageCount: 64,
    reading: { state: "notStarted" },
  });
  expect(strip.slice(0, 12).map(({ title }) => title)).toEqual(
    ordinary.map(({ title }) => title),
  );
  expect(ordinary).toHaveLength(STRIP_CHAPTERS);
  expect(
    (await tiles(backendFor("designs"))).map(({ title }) => title),
  ).not.toContain(NUMBERED(STRIP_SERIES_NUMBER));
  expect(
    (await tiles(backendFor("designs-strip"))).map(({ title }) => title),
  ).toContain(NUMBERED(STRIP_SERIES_NUMBER));
  expect(await tilesApartFrom("designs-strip", [STRIP_SERIES_NUMBER])).toEqual({
    same: true,
    differing: [],
  });
});

test("names the designs' two folders on a first launch, Manga holding 214 books, and no more than the base says of the rest", async () => {
  const backend = backendFor("designs-first-launch", "&folders=counting");
  const base = backendFor("designs");
  const { folders } = await backend.libraryFolders(null);
  const manga = folders.find(({ name }) => name === "Manga");
  const baseManga = (await base.libraryFolders(null)).folders.find(
    ({ name }) => name === "Manga",
  );

  expect(manga?.location).toBe("SD card › Manga");
  expect(await backend.libraryFolderBookCount(manga?.id ?? "")).toBe(214);
  expect(await base.libraryFolderBookCount(baseManga?.id ?? "")).toBe(107);
  expect(await tilesApartFrom("designs-first-launch", [])).toEqual({
    same: true,
    differing: [],
  });
});

test("lists one folder of 180 series beside the unreadable one in the first-launch-unreadable variant", async () => {
  const backend = backendFor(
    "designs-first-launch-unreadable",
    "&folders=unreadable",
  );
  const { folders } = await backend.libraryFolders(null);
  const comics = folders.find(({ name }) => name === "Comics");

  expect(folders.map(({ name, isAvailable }) => [name, isAvailable])).toEqual([
    ["Omnileaf", true],
    ["Comics", true],
    ["Old comics", false],
  ]);
  expect(
    await backend.folderSeriesCount(comics?.id ?? "", NEWEST_FIRST.filter),
  ).toBe(180);
  expect(await backend.libraryFolderBookCount(comics?.id ?? "")).toBe(214);
  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(12);
});

test("lists Comics with 214 books, Manga counting and Old comics empty, and blurs 18+ covers, in the settings-folders variant", async () => {
  const backend = backendFor("designs-settings-folders", "&folders=trouble");
  const { folders } = await backend.libraryFolders(null);
  const comics = folders.find(({ name }) => name === "Comics");
  const scans = await backend.libraryFolderScans();
  const scan = scans.find(({ task }) => task.kind === "adding");

  expect(folders.map(({ name, isAvailable }) => [name, isAvailable])).toEqual([
    ["Omnileaf", true],
    ["Comics", true],
    ["Manga", true],
    ["Old comics", false],
  ]);
  expect(scan?.task).toMatchObject({
    beingAdded: { name: "Manga", location: "SD card › Manga" },
    step: { kind: "running", count: { stage: "finding", found: 38 } },
  });
  expect(await backend.libraryFolderVisibleBookCount(comics?.id ?? "")).toBe(
    214,
  );
  expect((await backend.libraryAdultContent()).treatment).toBe("blur");
  expect((await backendFor("designs").libraryAdultContent()).treatment).toBe(
    "show",
  );
});

test("offers no downloaded series, and no smart filter for cleaning up, in the no-downloads variant", async () => {
  const backend = backendFor("designs-no-downloads");
  const base = backendFor("designs");

  expect((await backend.libraryFilterChoices()).smart).toEqual([
    "quickReads",
    "forgotten",
    "duplicates",
  ]);
  expect((await tiles(backend)).some(({ hasDownloads }) => hasDownloads)).toBe(
    false,
  );
  expect((await base.libraryFilterChoices()).smart).toContain("readyToCleanUp");
  expect(await tilesApartFrom("designs-no-downloads", [1, 4, 6])).toEqual({
    same: true,
    differing: [],
  });
});

test("saves Volume 3 of Series 04 on page 15 in the reader-problems variant, and on page 14 in the base", async () => {
  const volumeThree = async (kind: string) =>
    (await booksOf(backendFor(kind), 4))[2];

  expect((await volumeThree("designs-reader-problems"))?.reading).toEqual({
    state: "started",
    page: 15,
  });
  expect((await volumeThree("designs"))?.reading).toEqual({
    state: "started",
    page: 14,
  });
});

test("continues Series 04 on Volume 10 and draws its volumes in the designs' tones in the volume-gaps variant", async () => {
  const backend = backendFor("designs-volume-gaps");
  const books = await booksOf(backend, 4);
  const volume = (number: number) =>
    books.find(({ title }) => title === `Volume ${String(number)}`);
  const [tile] = (await tiles(backend)).filter(
    ({ title }) => title === NUMBERED(4),
  );

  expect(tile?.continuesFrom).toBe(sampleBookId(4, volume(10)?.position ?? 0));
  expect(volume(10)).toMatchObject({
    pageCount: 190,
    reading: { state: "started", page: 42 },
  });
  expect([1, 2, 3, 4, 7, 8, 9].map((n) => volume(n)?.reading.state)).toEqual(
    Array.from({ length: 7 }, () => "read"),
  );
  expect(volume(11)?.reading.state).toBe("notStarted");
  expect(volume(12)).toMatchObject({
    reading: { state: "notStarted" },
    isNew: true,
  });
  expect(
    [1, 2, 3, 4, 7, 8, 9, 10, 11, 12].map((n) =>
      /covers\/4-(\d)-/u.exec(volume(n)?.cover ?? "")?.at(1),
    ),
  ).toEqual(["1", "2", "3", "4", "2", "3", "4", "5", "1", "2"]);
});

test("draws the split series' volumes in the designs' tones, with Volume 5 unread, in the split-series variant", async () => {
  const backend = backendFor(
    "designs-split-series",
    "&missing=drive&volume6=present",
  );
  const books = await booksOf(backend, 4);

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
  expect(
    books.map(({ cover }) => /covers\/4-(\d)-/u.exec(cover ?? "")?.at(1)),
  ).toEqual(["1", "2", "3", "4", "5", "1", "2", "3"]);
  expect(books.filter(({ isBookmarked }) => isBookmarked)).toHaveLength(2);
});

test("finds Series 04, The Harbour Letters and Series 01 in that order, and two chapter titles, in a search for harbour on the not-connected-search variant", async () => {
  const asked = "&missing=drive&search=harbour&shownmissing=anyway";
  const backend = backendFor("designs-not-connected-search", asked);
  const search = { text: "harbour", filter: NEWEST_FIRST.filter };
  const found = await listedBy(backend, search);
  const chapters = await backend.librarySearchChapters(search, null);

  expect(found.series.map(({ title }) => title)).toEqual([
    NUMBERED(4),
    "The Harbour Letters",
    NUMBERED(1),
  ]);
  expect(
    chapters.hits.map(({ title, seriesTitle }) => [title, seriesTitle]),
  ).toEqual([
    ["Chapter 12 · The Harbour Gate at Night", NUMBERED(4)],
    ["Chapter 4 · Salt and Harbour Lights", NUMBERED(2)],
  ]);
  expect((await booksOf(backend, 2)).map(({ title }) => title)).toEqual([
    "Chapter 1",
    "Chapter 2",
    "Chapter 3",
    "Chapter 4 · Salt and Harbour Lights",
    "Chapter 5",
  ]);
  expect(await backend.librarySearchCount(search)).toBe(3);
  expect(
    found.series.find(({ title }) => title === NUMBERED(1))?.bookCount,
  ).toBe(12);
  expect(
    (await tiles(backendFor("designs"))).find(
      ({ title }) => title === NUMBERED(1),
    )?.bookCount,
  ).toBe(3);
});

test("heads the not-connected search's shelf with Series 04 and leaves a search of the base as it was", async () => {
  const base = backendFor("designs", "&search=harbour");
  const search = { text: "harbour", filter: NEWEST_FIRST.filter };
  const chapters = await base.librarySearchChapters(search, null);

  expect(chapters.hits.map(({ title }) => title)).toEqual([
    "Volume 3 · The Harbour Gate at Night",
    "Volume 4 · Salt and Harbour Lights",
  ]);
  expect(
    (await listedBy(base, search)).series.map(({ title }) => title),
  ).toEqual([NUMBERED(1), "The Harbour Letters"]);
});

test("picks the place the designs name for a moved home folder, and the ordinary sample's own place without the designs", async () => {
  const picked = async (content: string) =>
    (
      await backendFor(
        content,
        "&platform=android&homepick=empty",
      ).chooseHomeFolder()
    )?.location;

  expect(await picked("designs")).toBe(
    "Internal storage › Documents › Omnileaf",
  );
  expect(await picked("sample")).toBe("Internal storage › Folder");
});

test("keeps the strip series beside a missing folder's hiding of Series 02 and 07 in the strip variant, with the missing drive asked for", async () => {
  const backend = backendFor("designs-strip", "&missing=drive");
  const strip = await booksOf(backend, STRIP_SERIES_NUMBER);

  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(11);
  expect(strip).toHaveLength(13);
  expect(strip.every(({ file }) => file.kind === "present")).toBe(true);
  expect(
    (await backend.seriesOverview(sampleSeriesId(STRIP_SERIES_NUMBER)))
      .connection,
  ).toEqual({ kind: "connected" });
});

test("leaves Series 04's Volume 5 unread in the base with 2 h 36 min still left, and keeps it at page 31 in the volume-5-started variant", async () => {
  const base = backendFor("designs");
  const started = backendFor("designs-volume-5-started");
  const [baseBooks, startedBooks] = await Promise.all([
    booksOf(base, 4),
    booksOf(started, 4),
  ]);
  const baseOverview = await base.seriesOverview(sampleSeriesId(4));

  expect(baseBooks[4]?.reading).toEqual({ state: "notStarted" });
  expect(baseOverview.bookmarkCount).toBe(2);
  expect(baseOverview.upNext?.title).toBe("Volume 3");
  expect(startedBooks[4]?.reading).toEqual({ state: "started", page: 31 });
  expect(startedBooks.map(({ pageCount }) => pageCount)).toEqual([
    188, 176, 192, 184, 190, 186, 200, 196,
  ]);
  expect(baseOverview.secondsLeft).toBe(
    (await started.seriesOverview(sampleSeriesId(4))).secondsLeft,
  );
  expect(await tilesApartFrom("designs-volume-5-started", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("continues Series 04 on Volume 10 at page 42, with Volume 3's chapters and the first special read, in the tabs-volume-10 variant", async () => {
  const backend = backendFor("designs-tabs-volume-10");
  const overview = await backend.seriesOverview(sampleSeriesId(4));
  const books = await booksOf(backend, 4);
  const stateOf = (title: string) =>
    books.find((book) => book.title === title)?.reading.state;

  expect(overview.upNext?.title).toBe("Volume 10");
  expect(overview.upNext?.reading).toEqual({ state: "started", page: 42 });
  expect(overview.volumesRead).toEqual({ volumes: 12, read: 9 });
  expect(
    books
      .filter(({ title }) => title.startsWith("Volume 3 · "))
      .every(({ reading }) => reading.state === "read"),
  ).toBe(true);
  expect([stateOf("Volume 11"), stateOf("Volume 12")]).toEqual([
    "notStarted",
    "notStarted",
  ]);
  expect([stateOf("Special 1"), stateOf("Special 2")]).toEqual([
    "read",
    "notStarted",
  ]);
  expect(await tilesApartFrom("designs-tabs-volume-10", [4])).toEqual({
    same: true,
    differing: [],
  });
});

test("finds the not-connected search's series and chapters, all connected, in the harbour-search variant", async () => {
  const backend = backendFor("designs-harbour-search", "&search=harbour");
  const search = { text: "harbour", filter: NEWEST_FIRST.filter };
  const found = await listedBy(backend, search);
  const chapters = await backend.librarySearchChapters(search, null);

  expect(found.series.map(({ title }) => title)).toEqual([
    NUMBERED(4),
    "The Harbour Letters",
    NUMBERED(1),
  ]);
  expect(chapters.hits.map(({ title }) => title)).toEqual([
    "Chapter 12 · The Harbour Gate at Night",
    "Chapter 4 · Salt and Harbour Lights",
  ]);
  expect(chapters.hits.map(({ file }) => file.kind)).toEqual([
    "present",
    "present",
  ]);
});

test("says where each series matched, where Series 04's reading stands and the volume of its chapter, as the engine would, in the harbour-search variant", async () => {
  const backend = backendFor("designs-harbour-search", "&search=harbour");
  const search = { text: "harbour", filter: NEWEST_FIRST.filter };
  const found = await backend.librarySearch(null, search, "reasons");
  const chapters = await backend.librarySearchChapters(search, null);

  expect(
    found.series.map(({ series, matched, place }) => ({
      title: series.title,
      matched,
      place:
        place === null
          ? null
          : { title: place.title, kind: place.kind, page: place.page },
    })),
  ).toEqual([
    {
      title: NUMBERED(4),
      matched: [{ field: "tag", name: "Harbour gate" }],
      place: { title: "Volume 3", kind: "volume", page: 14 },
    },
    {
      title: "The Harbour Letters",
      matched: [{ field: "title" }],
      place: null,
    },
    {
      title: NUMBERED(1),
      matched: [
        { field: "tag", name: "Harbour life" },
        { field: "person", name: "Author Harbour", role: "writer" },
      ],
      place: null,
    },
  ]);
  expect(chapters.hits.map(({ volume }) => volume)).toEqual([3, null]);
});

test("lists seven categories and shows New chapters as a tab in the more-categories variant, and leaves the 128-series variant's four", async () => {
  const backend = backendFor("designs-more-categories");
  const names = async (asked: FakeBackend) =>
    (await asked.libraryCategories()).map(({ name }) => name);

  expect(await names(backend)).toEqual([
    "Reading",
    "Manga",
    "Comics",
    "Plan to read",
    "Favourites",
    "Seinen",
    "Sea stories",
  ]);
  expect(await backend.libraryTabs()).toEqual([
    { id: { kind: "all" }, isHidden: false },
    { id: { kind: "newChapters" }, isHidden: false },
  ]);
  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(128);
  expect(await names(backendFor("designs-128-series"))).toEqual([
    "Reading",
    "Manga",
    "Comics",
    "Plan to read",
  ]);
  expect(
    (await backendFor("designs-128-series").libraryTabs()).find(
      ({ id }) => id.kind === "newChapters",
    )?.isHidden,
  ).toBe(true);
});

test("keeps two people from the file, story and art, in the edit-details-two-people variant, and the rest as the edit-details variant", async () => {
  const backend = backendFor(
    "designs-edit-details-two-people",
    "&details=file",
  );
  const details = await backend.seriesDetails(sampleSeriesId(4));
  const twelve = await backendFor(
    "designs-edit-details",
    "&details=file",
  ).seriesDetails(sampleSeriesId(4));

  expect(
    details.people.fromFile.map(({ name, roles }) => [
      rolesWording(roles),
      name,
    ]),
  ).toEqual([
    ["Story", "Author A"],
    ["Art", "Author C"],
  ]);
  expect({ ...details, people: null }).toEqual({ ...twelve, people: null });
});

test("gives the long-titled series' eight volumes the page counts the designs draw, and Author A Series 06's letters, in the long-title variant", async () => {
  const backend = backendFor("designs-long-title");
  const books = await booksOf(backend, 19);
  const six = await backend.seriesOverview(sampleSeriesId(6));

  expect(books.map(({ pageCount }) => pageCount)).toEqual([
    188, 176, 192, 184, 190, 186, 200, 196,
  ]);
  expect(
    six.creators.map(({ name, roles }) => [name, rolesWording(roles)]),
  ).toEqual([["Author A", "Story and letters"]]);
  expect(
    (await backendFor("designs").seriesOverview(sampleSeriesId(6))).creators,
  ).toHaveLength(1);
});

test("offers the designs' file summary back in the base's Edit details, and the ordinary sample's own without the designs", async () => {
  const summaryOf = async (content: string) =>
    (
      await backendFor(content, "&details=file").seriesDetails(
        sampleSeriesId(4),
      )
    ).summary.fromFile;

  expect(await summaryOf("designs")).toBe(
    "A lighthouse keeper’s apprentice spends every winter writing letters to a sister across the northern sea.",
  );
  expect(await summaryOf("sample")).toBe(
    "A lighthouse keeper’s apprentice spends a winter writing letters.",
  );
});

async function webtoonTilesApart(kind: string): Promise<string[]> {
  const [webtoon, variant] = await Promise.all([
    tiles(backendFor("designs-webtoon")),
    tiles(backendFor(kind)),
  ]);
  return variant
    .filter(
      (tile) =>
        JSON.stringify(tile) !==
        JSON.stringify(webtoon.find(({ id }) => id === tile.id)),
    )
    .map(({ title }) => title);
}

test("leaves only the chapter being read of Series 07 not connected, once a folder is missing", async () => {
  const backend = backendFor(
    "designs-chapter-not-connected",
    "&platform=android&missing=drive",
  );
  const overview = await backend.seriesOverview(sampleSeriesId(7));
  const books = await booksOf(backend, 7);
  const away = books.filter(({ file }) => file.kind === "notConnected");

  expect(overview.connection).toEqual({
    kind: "partlyConnected",
    booksNotConnected: 1,
  });
  expect(overview.sections.map(({ section }) => section)).toEqual(["chapters"]);
  expect(books).toHaveLength(142);
  expect(away.map(({ title, reading }) => [title, reading])).toEqual([
    ["Chapter 138", { state: "started", page: 32 }],
  ]);
  expect(await backend.bookMissingFolder(sampleBookId(7, 138))).not.toBeNull();
  expect(await backend.bookMissingFolder(sampleBookId(7, 137))).toBeNull();
});

test("keeps every chapter of Series 07 connected while no folder is missing, and the library as the webtoon variant draws it", async () => {
  const books = await booksOf(backendFor("designs-chapter-not-connected"), 7);

  expect(books.every(({ file }) => file.kind === "present")).toBe(true);
  expect(await webtoonTilesApart("designs-chapter-not-connected")).toEqual([]);
});

test("finds a book read by the name its number gives it only once told such names", async () => {
  const backend = backendFor("designs-file-named");
  const typed = { kind: "books", matching: "volume 3" } as const;

  const named = await backend.readingHistory(null, {
    ...typed,
    names: numberedNames(),
  });
  const untold = await backend.readingHistory(null, typed);

  const titles = [named, untold].map(({ entries }) =>
    entries.map((entry) => entry.bookTitle),
  );
  expect(titles[0]).toContain("Sample Series 22 v03");
  expect(titles[1]).not.toContain("Sample Series 22 v03");
});
