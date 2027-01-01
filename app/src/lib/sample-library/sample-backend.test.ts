import { expect, test, vi } from "vitest";

import { NEW_APP_LOCK } from "#lib/app-lock/app-lock.ts";
import {
  type DetailEdits,
  type DetailField,
  type LibraryFilter,
  type LibraryListing,
  type PanelTurn,
} from "#lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "#lib/ipc/fake-backend.ts";

import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import {
  LONG_TITLE,
  OWN_TITLE,
  STRIP_CHAPTER_PAGES,
  STRIP_CHAPTERS,
  STRIP_SERIES_NUMBER,
  sampleBookId,
  sampleSeriesId,
} from "./sample-library.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";
import { NEW_LIBRARY_TABS } from "#lib/library/library-tabs.ts";
import { shownRole } from "#lib/series/creator-role.ts";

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

function kindAndNumbers(
  book: { kind: unknown; numbers: unknown } | null,
): { kind: unknown; numbers: unknown } | null {
  return book === null ? null : { kind: book.kind, numbers: book.numbers };
}

function backendFor(search = "") {
  const emitted: string[] = [];
  const backend = sampleBackend(scenarioFrom(new URLSearchParams(search)), {
    emit: (event) => emitted.push(event),
  });
  return { backend, emitted };
}

type RemovalTarget = Parameters<FakeBackend["removeFromLibrary"]>[0][number];

type ScanStates = Awaited<ReturnType<FakeBackend["libraryFolderScans"]>>;

function finishedRescanOf(states: ScanStates) {
  const [state] = states;
  if (
    state?.task.kind !== "rescanning" ||
    state.task.step.kind !== "finished"
  ) {
    throw new Error("no rescan of the sample folder finished");
  }
  return state.task.step.result;
}

function finishedAddOf(states: ScanStates) {
  const [state] = states;
  if (state?.task.kind !== "adding" || state.task.step.kind !== "finished") {
    throw new Error("no add of the sample folder finished");
  }
  return state.task.step.result;
}

test("lists the library as the boards draw it, newest first", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySeries(null, NEWEST_FIRST);

  expect(page.series.slice(0, 5).map((series) => series.title)).toEqual([
    "Sample Series 01",
    "Sample Series 04",
    "Sample Series 02",
    LONG_TITLE,
    "Sample Series 03",
  ]);
});

test("bundles no release notes, so the sample library never shows what's new", async () => {
  const { backend } = backendFor();

  const answers = [
    await backend.whatsNew(),
    await backend.whatsNewNotice({ kind: "notRecorded" }),
  ];

  expect(answers).toEqual([
    { installed: null, earlier: [] },
    { kind: "nothing" },
  ]);
});

test("counts each series' books not yet read", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySeries(null, NEWEST_FIRST);

  expect(
    page.series.find((series) => series.title === "Sample Series 04")
      ?.unreadCount,
  ).toBe(6);
});

test("pages through every series with a cursor", async () => {
  const { backend } = backendFor();
  const titles: string[] = [];

  let next: string | null = null;
  do {
    const page = await backend.librarySeries(next, NEW_LIBRARY_LISTING);
    titles.push(...page.series.map((series) => series.title));
    next = page.next;
  } while (next !== null);

  expect(titles).toHaveLength(21);
  expect(await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter)).toBe(21);
});

test("lists only series with every book read when asked for finished ones", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    filter: { ...NEW_LIBRARY_LISTING.filter, finished: "only" },
  });

  expect(page.series.map((series) => series.title)).toEqual([
    "Sample Series 02",
    "Sample Series 05",
    "Sample Series 09",
    "Sample Series 15",
    "Sample Series 17",
  ]);
});

test("opens Volume 3 of Sample Series 04 on its saved page beside its neighbours", async () => {
  const { backend } = backendFor();

  const opened = await backend.openBook(sampleBookId(4, 3), []);

  expect(opened.title).toBe("Volume 3");
  expect(opened.pages).toHaveLength(192);
  expect(opened.startPage).toBe(13);
  expect(opened.previous?.title).toBe("Volume 2");
  expect(opened.next?.title).toBe("Volume 4");
});

test("opens a volume with its kind and number and its neighbours' own", async () => {
  const { backend } = backendFor();

  const opened = await backend.openBook(sampleBookId(4, 3), []);

  expect([opened.previous, opened, opened.next].map(kindAndNumbers)).toEqual([
    { kind: "volume", numbers: { first: 2, last: 2 } },
    { kind: "volume", numbers: { first: 3, last: 3 } },
    { kind: "volume", numbers: { first: 4, last: 4 } },
  ]);
});

test("opens a chapter with its kind and number and its neighbours' own", async () => {
  const { backend } = backendFor();

  const opened = await backend.openBook(sampleBookId(11, 148), []);

  expect([opened.previous, opened, opened.next].map(kindAndNumbers)).toEqual([
    { kind: "chapter", numbers: { first: 147, last: 147 } },
    { kind: "chapter", numbers: { first: 148, last: 148 } },
    { kind: "chapter", numbers: { first: 149, last: 149 } },
  ]);
});

test("opens a chapter filed in a volume as a chapter, and the next one with its number", async () => {
  const { backend } = backendFor();

  const opened = await backend.openBook(sampleBookId(21, 8), []);

  expect([opened.previous, opened, opened.next].map(kindAndNumbers)).toEqual([
    { kind: "chapter", numbers: { first: 7, last: 7 } },
    { kind: "chapter", numbers: { first: 8, last: 8 } },
    { kind: "chapter", numbers: { first: 9, last: 9 } },
  ]);
});

test("leaves the book before the first and the book after the last out", async () => {
  const { backend } = backendFor();

  const first = await backend.openBook(sampleBookId(4, 1), []);
  const last = await backend.openBook(sampleBookId(4, 8), []);

  expect([first.previous, last.next]).toEqual([null, null]);
  expect(kindAndNumbers(first.next)).toEqual({
    kind: "volume",
    numbers: { first: 2, last: 2 },
  });
});

const VOLUME_3_START_PAGE = 13;

async function openVolume3(backend: FakeBackend, page = VOLUME_3_START_PAGE) {
  await backend.readingRestored(sampleBookId(4, 3), page, 0, "opened");
}

test("keeps the page last shown, so the series carries on from it", async () => {
  const { backend, emitted } = backendFor();
  await openVolume3(backend);

  await backend.pageShown(sampleBookId(4, 3), 40, 0);
  const overview = await backend.seriesOverview(sampleSeriesId(4));

  expect(overview.upNext?.reading).toEqual({ state: "started", page: 41 });
  expect(emitted).toContain("reading-saved");
});

const VOLUME_3_LAST_PAGE = 191;

test("marks a volume read once its last page is shown, so the series carries on from the next", async () => {
  const { backend } = backendFor();
  const before = await backend.seriesOverview(sampleSeriesId(4));
  await openVolume3(backend);

  await backend.pageShown(sampleBookId(4, 3), VOLUME_3_LAST_PAGE, 0);
  const after = await backend.seriesOverview(sampleSeriesId(4));

  expect({
    title: after.upNext?.title,
    readCount: after.readCount - before.readCount,
    volumesRead:
      (after.volumesRead?.read ?? 0) - (before.volumesRead?.read ?? 0),
  }).toEqual({ title: "Volume 4", readCount: 1, volumesRead: 1 });
});

test("leaves a started volume unread when the reader opens it on its last page", async () => {
  const { backend } = backendFor();

  await openVolume3(backend, VOLUME_3_LAST_PAGE);
  const overview = await backend.seriesOverview(sampleSeriesId(4));

  expect(overview.upNext?.title).toBe("Volume 3");
});

test("marks a volume read once the reader turns forward from the last page it opened on", async () => {
  const { backend } = backendFor();
  await openVolume3(backend, VOLUME_3_LAST_PAGE);

  await backend.turnedPastEnd(sampleBookId(4, 3));
  const overview = await backend.seriesOverview(sampleSeriesId(4));

  expect(overview.upNext?.title).toBe("Volume 4");
});

test("marks books read and says the library changed", async () => {
  const { backend, emitted } = backendFor();

  await backend.markBooks([sampleBookId(4, 3), sampleBookId(4, 4)], "read");
  const overview = await backend.seriesOverview(sampleSeriesId(4));

  expect(overview.readCount).toBe(4);
  expect(emitted).toContain("library-changed");
});

test("says the library changed when screenshot mode turns on or off, and not when it stays as it is", async () => {
  const { backend, emitted } = backendFor();

  await backend.setScreenshotMode(false);
  const staying = emitted.filter((event) => event === "library-changed");
  await backend.setScreenshotMode(true);
  await backend.setScreenshotMode(true);
  await backend.setScreenshotMode(false);

  expect([
    staying.length,
    emitted.filter((event) => event === "library-changed").length,
  ]).toEqual([0, 2]);
});

test("counts the books of each sample folder after reconnecting and removing a book", async () => {
  const { backend, emitted } = backendFor("missing=folder");
  const { folders } = await backend.libraryFolders(null);
  const linked = folders.filter((folder) => folder.kind === "linked");
  const reconnected = linked.find((folder) => folder.name === "Comics");
  const primary = linked.find((folder) => folder.name !== "Comics");
  if (primary === undefined || reconnected === undefined) {
    throw new Error("expected both sample folders");
  }
  const total = await backend.libraryFolderBookCount(primary.id);
  await backend.relocateLibraryFolder(reconnected.id);

  expect(await backend.libraryFolderVisibleBookCount(reconnected.id)).toBe(102);
  expect(await backend.libraryFolderVisibleBookCount(primary.id)).toBe(
    total - 102,
  );

  await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(3, 1) }],
    false,
  );

  expect(await backend.libraryFolderVisibleBookCount(reconnected.id)).toBe(101);
  expect(await backend.libraryFolderVisibleBookCount(primary.id)).toBe(
    total - 102,
  );
  expect(emitted).toContain("folder-count-visibility-changed");
});

test("shows an empty library when asked for one", async () => {
  const { backend } = backendFor("library=empty");

  const page = await backend.librarySeries(null, NEW_LIBRARY_LISTING);

  expect(page.series).toEqual([]);
});

test("fails to load the library when asked to", async () => {
  const { backend } = backendFor("library=failed");

  const listing = backend.librarySeries(null, NEW_LIBRARY_LISTING);

  await expect(listing).rejects.toBeInstanceOf(CommandFailure);
});

test("counts the library and names its categories while its covers are still loading", async () => {
  const { backend } = backendFor("library=loading");
  const listing = (async () =>
    backend.librarySeries(null, NEW_LIBRARY_LISTING))();
  const ready = backendFor().backend;

  const counted = await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter);
  const categories = await backend.libraryCategories();

  expect(counted).toBe(
    await ready.librarySeriesCount(NEW_LIBRARY_LISTING.filter),
  );
  expect(categories).toEqual(await ready.libraryCategories());
  expect(
    await Promise.race([
      listing.then(() => "listed"),
      Promise.resolve("still loading"),
    ]),
  ).toBe("still loading");
});

test("can't open a book whose file is missing", async () => {
  const { backend } = backendFor("volume6=missing");

  const opening = (async () => backend.openBook(sampleBookId(4, 6), []))();

  await expect(opening).rejects.toBeInstanceOf(CommandFailure);
});

test("names a book's file after its title", async () => {
  const { backend } = backendFor();

  const file = await backend.bookFile(sampleBookId(4, 3));

  expect(file).toEqual({ name: "Volume 3.cbz", fileType: "cbz" });
});

test("names no file for a book the library doesn't hold", async () => {
  const { backend } = backendFor();

  const file = await backend.bookFile(sampleBookId(4, 99));

  expect(file).toBeNull();
});

test("hides no file types to begin with", async () => {
  const { backend } = backendFor();

  const hidden = await backend.hiddenFileTypes();

  expect(hidden).toEqual([]);
});

test("can't open Volume 6 when its file is of a type this version doesn't read", async () => {
  const { backend } = backendFor("volume6=unsupported");

  const opening = (async () => backend.openBook(sampleBookId(4, 6), []))();

  await expect(opening).rejects.toMatchObject({
    error: { code: "bookTypeUnsupported" },
  });
});

test("can't open a book whose folder is missing, as not connected", async () => {
  const { backend } = backendFor("?missing=folder");

  const opening = (async () => backend.openBook(sampleBookId(3, 1), []))();

  await expect(opening).rejects.toMatchObject({
    error: { code: "bookNotConnected" },
  });
});

test("names Volume 6's file as a CBR file when this version can't read it", async () => {
  const { backend } = backendFor("volume6=unsupported");

  const file = await backend.bookFile(sampleBookId(4, 6));

  expect(file).toEqual({ name: "Volume 6.cbr", fileType: "cbr" });
});

test("hides files like Volume 6's until their type is shown again", async () => {
  const { backend } = backendFor("volume6=unsupported");

  const hidden = await backend.hideFilesLike(sampleBookId(4, 6));
  const listed = await backend.hiddenFileTypes();
  await backend.showFileType("cbr");

  expect(hidden).toBe("cbr");
  expect(listed).toEqual(["cbr"]);
  expect(await backend.hiddenFileTypes()).toEqual([]);
});

test("lists the file types hidden in order", async () => {
  const { backend } = backendFor("volume6=unsupported");

  await backend.hideFileType("rar");
  await backend.hideFilesLike(sampleBookId(4, 6));

  expect(await backend.hiddenFileTypes()).toEqual(["cbr", "rar"]);
});

test("starts with CBR and RAR hidden when asked to", async () => {
  const { backend } = backendFor("hidden=types");

  expect(await backend.hiddenFileTypes()).toEqual(["cbr", "rar"]);
});

test("hides a type shown again once more, as Undo asks", async () => {
  const { backend } = backendFor("hidden=types");

  await backend.showFileType("rar");
  const shown = await backend.hiddenFileTypes();
  await backend.hideFileType("rar");

  expect(shown).toEqual(["cbr"]);
  expect(await backend.hiddenFileTypes()).toEqual(["cbr", "rar"]);
});

test("refuses to hide a file type this version reads", async () => {
  const { backend } = backendFor();

  const hiding = (async () => backend.hideFileType("cbz"))();

  await expect(hiding).rejects.toMatchObject({
    error: { code: "fileTypeRead" },
  });
});

test("names the file types a rescan skipped when asked to", async () => {
  const { backend } = backendFor("skipped=types");

  await backend.rescanLibraryFolder("folder", "untilForgotten");
  const rescan = finishedRescanOf(await backend.libraryFolderScans());

  expect(
    rescan.skippedTypes?.map(({ fileType, files }) => [fileType, files]),
  ).toEqual([
    ["cbr", 3],
    ["rar", 1],
  ]);
  expect(rescan.outcome).toMatchObject({ unsupportedBooks: 4 });
});

test("adds a folder holding only files of types it skips when asked to", async () => {
  const { backend } = backendFor("skipped=types");

  await backend.addLibraryFolder("untilForgotten", null);
  const scan = finishedAddOf(await backend.libraryFolderScans());

  expect(scan).toMatchObject({ books: 0, unsupportedBooks: 4 });
  expect(scan.skippedTypes?.map(({ fileType }) => fileType)).toEqual([
    "cbr",
    "rar",
  ]);
});

test("answers on the platform asked for", async () => {
  const { backend } = backendFor("platform=ios");

  const info = await backend.appInfo();

  expect(info.platform).toBe("ios");
});

test("draws the window solid on every platform unless asked for Mica", async () => {
  const backdrops = await Promise.all(
    [
      "platform=windows",
      "platform=macos",
      "platform=windows&backdrop=mica",
    ].map(
      async (search) =>
        (await backendFor(search).backend.appInfo()).windowBackdrop,
    ),
  );

  expect(backdrops).toEqual(["none", "none", "mica"]);
});

test("reports a problem with the platform's system and a log in stand-ins", async () => {
  const { backend } = backendFor("platform=ios");

  const report = await backend.problemReport();

  expect(report.system).toBe("iOS 26");
  expect(report.log.join("\n")).not.toContain("Sample Series");
});

test("shows a series with its books gone when asked to", async () => {
  const { backend } = backendFor("?series=empty");
  const series = sampleSeriesId(4);

  const overview = await backend.seriesOverview(series);
  const books = await backend.seriesBooks(
    series,
    { shown: "all", direction: "ascending" },
    null,
  );

  expect([overview.bookCount, overview.upNext, books.books]).toEqual([
    0,
    null,
    [],
  ]);
});

test("lists no books of a series the library doesn't have", async () => {
  const { backend } = backendFor();

  const page = await backend.seriesBooks(
    sampleSeriesId(99),
    { shown: "all", direction: "ascending" },
    null,
  );

  expect(page).toEqual({ books: [], next: null });
});

test("numbers each book from its title, as a volume or a chapter", async () => {
  const { backend } = backendFor();
  const firstOf = async (series: number) =>
    (
      await backend.seriesBooks(
        sampleSeriesId(series),
        { shown: "all", direction: "ascending" },
        null,
      )
    ).books[0];

  const books = [await firstOf(4), await firstOf(11)];

  expect(
    books.map((book) => [
      book?.kind,
      book?.numbers,
      book?.volume,
      book?.section,
    ]),
  ).toEqual([
    ["volume", { first: 1, last: 1 }, null, "volumes"],
    ["chapter", { first: 1, last: 1 }, null, "chapters"],
  ]);
});

test("lists only the books of the section asked for", async () => {
  const { backend } = backendFor();
  const listed = async (section: "volumes" | "chapters") =>
    (
      await backend.seriesBooks(
        sampleSeriesId(4),
        { shown: "all", direction: "ascending", section },
        null,
      )
    ).books.length;

  const counts = [await listed("volumes"), await listed("chapters")];

  expect(counts).toEqual([8, 0]);
});

test("sums up each series by its year, the books in each section, the volumes it misses and its last volume", async () => {
  const { backend } = backendFor();
  const summed = async (series: number) => {
    const overview = await backend.seriesOverview(sampleSeriesId(series));
    return [
      overview.year,
      overview.sections,
      overview.missingVolumes,
      overview.lastVolume,
    ];
  };

  const overviews = [await summed(4), await summed(11)];

  expect(overviews).toEqual([
    [2008, [{ section: "volumes", bookCount: 8, readCount: 2 }], [], 8],
    [2015, [{ section: "chapters", bookCount: 154, readCount: 147 }], [], null],
  ]);
});

test("keeps demo provenance with the values it displays after a source-only edit", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const before = await backend.seriesOverview(id);
  expect(before).toMatchObject({
    detailSources: { title: "folderName", year: "files", creators: "files" },
  });

  await backend.editSeriesDetails(id, {
    title: before.title,
    people: before.creators.map(({ name, roles }) => ({ name, roles })),
    tags: null,
    summary: null,
    isMarkedAdult: false,
  });

  expect(await backend.seriesOverview(id)).toMatchObject({
    title: before.title,
    year: before.year,
    creators: before.creators,
    detailSources: { title: "edited", year: "files", creators: "edited" },
  });
});

test("says the sample's volume and chapter numbers came from the file names and its format from the files", async () => {
  const { backend } = backendFor();
  const sourcesOf = async (number: number) =>
    (await backend.seriesOverview(sampleSeriesId(number))).detailSources;

  expect([await sourcesOf(4), await sourcesOf(11)]).toEqual([
    expect.objectContaining({
      volumes: "fileName",
      chapters: null,
      format: "files",
    }),
    expect.objectContaining({
      volumes: null,
      chapters: "fileName",
      format: "files",
    }),
  ]);
});

test("includes the held ranges in the same overview that names missing volumes", async () => {
  const { backend } = backendFor();

  await expect(
    backend.seriesOverview(sampleSeriesId(4)),
  ).resolves.toMatchObject({
    numbering: {
      volumes: { ranges: [{ first: 1, last: 8 }], moreRanges: 0 },
      looseChapters: { ranges: [], moreRanges: 0 },
    },
    missingVolumes: [],
  });
  await expect(
    backend.seriesOverview(sampleSeriesId(11)),
  ).resolves.toMatchObject({
    numbering: {
      volumes: { ranges: [], moreRanges: 0 },
      looseChapters: { ranges: [{ first: 1, last: 154 }], moreRanges: 0 },
    },
    missingVolumes: [],
  });
});

test("lists each series book with its own cover, and none for a book whose file is missing", async () => {
  const { backend } = backendFor();

  const { books } = await backend.seriesBooks(
    sampleSeriesId(4),
    { shown: "all", direction: "ascending" },
    null,
  );

  expect(books.map((book) => book.cover)).toEqual([
    "covers/4-2-1",
    "covers/4-2-2",
    "covers/4-2-3",
    "covers/4-2-4",
    "covers/4-2-5",
    null,
    "covers/4-2-7",
    "covers/4-2-8",
  ]);
});

test("relates Sample Series 04 to the series the boards draw beside it", async () => {
  const { backend } = backendFor();

  const overview = await backend.seriesOverview(sampleSeriesId(4));

  expect(
    overview.related.map(({ title, reason, readCount, bookCount }) => [
      title,
      reason,
      readCount,
      bookCount,
    ]),
  ).toEqual([
    ["Sample Series 07", { kind: "sameWriter" }, 3, 5],
    ["Sample Series 06", { kind: "sharedTag", tag: "Slice of life" }, 7, 9],
    ["Sample Series 01", { kind: "sameWriter" }, 9, 12],
  ]);
});

test("lists a creator's series with their role on each", async () => {
  const { backend } = backendFor();

  const found = await backend.creatorSeries("Author A");

  expect(
    found.slice(0, 3).map(({ title, roles }) => [title, shownRole(roles)]),
  ).toEqual([
    ["Sample Series 01", "storyAndArt"],
    ["Sample Series 04", "storyAndArt"],
    [LONG_TITLE, "story"],
  ]);
});

test("counts the series that name each creator", async () => {
  const { backend } = backendFor();

  const overview = await backend.seriesOverview(sampleSeriesId(19));

  expect(
    overview.creators.map(({ name, seriesCount }) => [name, seriesCount]),
  ).toEqual([
    ["Author A", 5],
    ["Author B", 1],
    ["Author C", 1],
    ["Author D", 1],
  ]);
});

test("keeps the boards' categories, each listing only its own series", async () => {
  const { backend } = backendFor();

  const categories = await backend.libraryCategories();
  const sea = await backend.categorySeries(
    "sea-stories",
    null,
    NEW_LIBRARY_LISTING,
  );

  expect(categories.map(({ name }) => name)).toEqual([
    "Reading",
    "Manga",
    "Comics",
    "Plan to read",
    "Favourites",
    "Seinen",
    "Sea stories",
  ]);
  expect(sea.series.length).toBeGreaterThan(0);
  expect(
    await backend.categorySeriesCount(
      "sea-stories",
      NEW_LIBRARY_LISTING.filter,
    ),
  ).toBe(sea.series.length);
});

test("lists and counts only the series in no category", async () => {
  const { backend } = backendFor();
  const categories = await backend.libraryCategories();
  await backend.labelSeries([sampleSeriesId(2), sampleSeriesId(5)], {
    categoriesAdded: [],
    categoriesRemoved: categories.map(({ id }) => id),
    categoriesCreated: [],
    tagsAdded: [],
    tagsRemoved: [],
  });
  const pages = await Promise.all(
    categories.map(async ({ id }) =>
      backend.categorySeries(id, null, NEW_LIBRARY_LISTING),
    ),
  );
  const categorised = new Set(
    pages.flatMap(({ series }) => series.map(({ title }) => title)),
  );
  const every = await backend.librarySeries(null, NEW_LIBRARY_LISTING);
  const uncategorised = every.series
    .map(({ title }) => title)
    .filter((title) => !categorised.has(title));

  const inNone = await backend.categorylessSeries(null, NEW_LIBRARY_LISTING);
  const count = await backend.categorylessSeriesCount(
    NEW_LIBRARY_LISTING.filter,
  );

  expect(uncategorised).toHaveLength(2);
  expect(inNone.series.map(({ title }) => title)).toEqual(uncategorised);
  expect(count).toBe(uncategorised.length);
});

test("keeps no categories in an empty library", async () => {
  const { backend } = backendFor("library=empty");

  expect(await backend.libraryCategories()).toEqual([]);
});

function filtered(filter: Partial<LibraryListing["filter"]>): LibraryListing {
  return {
    ...NEW_LIBRARY_LISTING,
    filter: { ...NEW_LIBRARY_LISTING.filter, ...filter },
  };
}

async function titlesFor(filter: Partial<LibraryListing["filter"]>) {
  const { backend } = backendFor();
  const page = await backend.librarySeries(null, filtered(filter));
  return page.series.map((series) => series.title);
}

test("offers the formats, languages and tags the sample library holds, with ratings and bookmarks", async () => {
  const { backend } = backendFor();

  const choices = await backend.libraryFilterChoices();

  expect(choices).toEqual({
    formats: ["comic", "manga", "book"],
    languages: ["ja", "en", "fr", "de"],
    tags: ["Slice of life", "Seinen", "Sea", "Letters"],
    ratesAdult: true,
    keepsBookmarks: true,
    smart: ["quickReads", "forgotten", "duplicates", "readyToCleanUp"],
  });
});

test("lists only the series of a format chosen", async () => {
  expect(await titlesFor({ formats: ["book"] })).toEqual([LONG_TITLE]);
});

test("lists only the series in one of the languages chosen", async () => {
  const titles = await titlesFor({ languages: ["fr", "de"] });

  expect(titles).toEqual([
    "Sample Series 03",
    "Sample Series 06",
    "Sample Series 10",
    "Sample Series 13",
    "Sample Series 17",
    "Sample Series 20",
  ]);
});

test("lists only the series carrying one of the tags chosen", async () => {
  expect(await titlesFor({ tags: ["Seinen"] })).toEqual(["Sample Series 04"]);
});

test("leaves out the adult series once 18+ is hidden, and lists only them once it is the only one", async () => {
  const hidden = await titlesFor({ adult: "hide" });
  const only = await titlesFor({ adult: "only" });

  expect(only).toEqual(["Sample Series 13", "Sample Series 17"]);
  expect(hidden).not.toContain("Sample Series 13");
  expect(hidden).toHaveLength(19);
});

test("lists only the series with a bookmarked page once Bookmarked is the only one", async () => {
  const { backend } = backendFor();
  const book = sampleBookId(6, 2);
  await backend.bookmarkPages(book, [3], true);

  const page = await backend.librarySeries(
    null,
    filtered({ bookmarked: "only" }),
  );

  expect(page.series.map((series) => series.title)).toEqual([
    "Sample Series 04",
    "Sample Series 06",
    "Sample Series 11",
  ]);
});

test("keeps note text local to its bookmark and hides it in Screenshot mode", async () => {
  const { backend, emitted } = backendFor();
  const book = sampleBookId(1, 1);
  const other = sampleBookId(1, 2);

  await backend.setBookmarkNote(book, 3, " Example 🌱 ");
  expect(await backend.bookmarkNote(book, 3)).toBe("Example 🌱");
  expect(await backend.bookmarkNote(other, 3)).toBeNull();
  expect(await backend.bookmarkNote(book, 4)).toBeNull();
  await backend.setBookmarkNote(book, 3, "Edited");
  await backend.setBookmarkNote(book, 3, "");
  expect(emitted).toEqual(["library-changed"]);
  await backend.setBookmarkNote(book, 3, "Example 🌱");
  await backend.setScreenshotMode(true);
  expect(() => backend.bookmarkNote(book, 3)).toThrow(CommandFailure);
  expect(() => backend.setBookmarkNote(book, 3, "Hidden")).toThrow(
    CommandFailure,
  );
  await backend.setScreenshotMode(false);
  expect(await backend.bookmarkNote(book, 3)).toBe("Example 🌱");
});

test("uses opaque receipts that restore a note once and respect newer bookmarks", async () => {
  const { backend } = backendFor();
  const book = sampleBookId(1, 1);
  const other = sampleBookId(1, 2);

  await backend.setBookmarkNote(book, 3, "Example");
  await backend.bookmarkPages(book, [1], true);
  await backend.setBookmarkNote(other, 3, "Other title");

  const { cleared, undo } = await backend.clearBookmarksUndoable([book, book]);
  expect(cleared).toEqual([{ book, pages: [1, 3] }]);
  expect(undo).not.toBeNull();
  if (undo === null) {
    throw new Error("no receipt for the cleared bookmarks");
  }
  expect(await backend.bookmarkNote(book, 3)).toBeNull();
  expect(await backend.undoLibraryChange(undo)).toBe("restored");
  expect(await backend.bookmarkNote(book, 3)).toBe("Example");
  expect(await backend.bookmarkNote(other, 3)).toBe("Other title");

  const { cleared: removed, undo: stale } =
    await backend.removeBookmarksUndoable(book, [4, 3, 3]);
  expect(removed).toEqual([{ book, pages: [3] }]);
  if (stale === null) {
    throw new Error("no receipt for the removed bookmark");
  }
  expect(await backend.removeBookmarksUndoable(book, [4, 3])).toEqual({
    cleared: [],
    undo: null,
  });
  await backend.setBookmarkNote(book, 3, "Newer");
  expect(await backend.undoLibraryChange(stale)).toBe("unavailable");
  expect(await backend.undoLibraryChange(undo)).toBe("restored");
  expect(await backend.bookmarkNote(book, 3)).toBe("Newer");
});

test("rejects invalid pages and notes without creating a bookmark", async () => {
  const { backend } = backendFor();
  const book = sampleBookId(1, 1);

  for (const page of [-1, 1.25, 0x1_0000_0000, Number.NaN]) {
    expect(() => backend.setBookmarkNote(book, page, "Example")).toThrow(
      CommandFailure,
    );
  }
  expect(() => backend.setBookmarkNote(book, 3, "🌱".repeat(501))).toThrow(
    CommandFailure,
  );
  expect(() => backend.setBookmarkNote(book, 3, "Example\0")).toThrow(
    CommandFailure,
  );
  expect(() => backend.setBookmarkNote(book, 1_000_000, "Example")).toThrow(
    CommandFailure,
  );
  await backend.setBookmarkNote(book, 1_000_000, " ");
  expect(await backend.clearBookmarks([book])).toEqual([]);

  await backend.setBookmarkNote(book, 3, "🌱".repeat(500));
  expect((await backend.bookmarkNote(book, 3))?.length).toBe(1_000);
  await backend.setBookmarkNote(book, 3, " \n\t ");
  expect(await backend.bookmarkNote(book, 3)).toBeNull();
  expect(await backend.clearBookmarks([book])).toEqual([{ book, pages: [3] }]);
});

test("uses seeded page bookmarks consistently and emits only null bookmark changes", async () => {
  const events: unknown[][] = [];
  const backend = sampleBackend(scenarioFrom(new URLSearchParams()), {
    emit: (...event) => events.push(event),
  });
  const book = sampleBookId(4, 2);

  expect((await backend.openBook(book, [])).bookmarkedPages).toEqual([0]);
  await backend.setBookmarkNote(book, 0, "Example");
  expect(events.filter(([event]) => event === "library-changed")).toEqual([]);

  const { cleared, undo } = await backend.clearBookmarksUndoable([book]);
  expect(cleared).toEqual([{ book, pages: [0] }]);
  expect((await backend.openBook(book, [])).bookmarkedPages).toEqual([]);
  if (undo === null) {
    throw new Error("no receipt for the seeded bookmark");
  }
  expect(await backend.undoLibraryChange(undo)).toBe("restored");
  expect(await backend.bookmarkNote(book, 0)).toBe("Example");
  expect(await backend.undoLibraryChange(undo)).toBe("restored");
  expect(events.filter(([event]) => event === "library-changed")).toEqual([
    ["library-changed", null],
    ["library-changed", null],
  ]);
});

test("reports only pages that an addition receipt still owns", async () => {
  const { backend, emitted } = backendFor();
  const book = sampleBookId(1, 1);
  await backend.bookmarkPages(book, [0], true);
  const added = await backend.addBookmarksUndoable([
    { book, pages: [0, 1, 2, 3] },
  ]);
  expect(added.added).toEqual([{ book, pages: [1, 2, 3] }]);
  if (added.undo === null) {
    throw new Error("no receipt for the added bookmarks");
  }
  expect(
    await backend.addBookmarksUndoable([{ book, pages: [0, 1, 2, 3] }]),
  ).toEqual({
    added: [],
    undo: null,
  });
  await backend.setBookmarkNote(book, 1, "New note");
  const { undo: later } = await backend.removeBookmarksUndoable(book, [2]);
  if (later === null) {
    throw new Error("no receipt for the removed bookmark");
  }
  expect(await backend.undoBookmarkAddition(later)).toEqual({ removed: [] });
  expect(await backend.undoLibraryChange(later)).toBe("restored");
  expect(await backend.undoBookmarkAddition(added.undo)).toEqual({
    removed: [{ book, pages: [3] }],
  });
  expect(await backend.undoBookmarkAddition(added.undo)).toEqual({
    removed: [],
  });
  expect(await backend.bookmarkNote(book, 1)).toBe("New note");
  expect(emitted).toEqual(Array<string>(5).fill("library-changed"));
});

test("expires old addition receipts without changing their bookmarks", async () => {
  const { backend } = backendFor();
  const book = sampleBookId(1, 1);
  const oldest = await backend.addBookmarksUndoable([{ book, pages: [1] }]);
  if (oldest.undo === null) {
    throw new Error("no receipt for the first bookmark");
  }
  for (let page = 2; page <= 33; page++) {
    await backend.addBookmarksUndoable([{ book, pages: [page] }]);
  }

  expect(await backend.undoBookmarkAddition(oldest.undo)).toEqual({
    removed: [],
  });
  expect((await backend.clearBookmarks([book]))[0]?.pages).toContain(1);
});

const STRIP_LAST_CHAPTER = STRIP_CHAPTERS;
const STRIP_CHAPTERS_RESET = [
  STRIP_LAST_CHAPTER - 3,
  STRIP_LAST_CHAPTER - 2,
  STRIP_LAST_CHAPTER - 1,
] as const;
const STRIP_RESET_PAGE = 1;
const STRIP_TITLE = "Sample Series 20";

async function showPageFromOne(
  backend: FakeBackend,
  book: string,
  pageFromOne: number,
) {
  await backend.readingRestored(book, pageFromOne, 0, "opened");
  await backend.pageShown(book, pageFromOne - 1, 0);
}

async function leaveStripPagesLeft(backend: FakeBackend, pagesLeft: number) {
  for (const chapter of STRIP_CHAPTERS_RESET) {
    await showPageFromOne(
      backend,
      sampleBookId(STRIP_SERIES_NUMBER, chapter),
      STRIP_RESET_PAGE,
    );
  }
  const leftOutsideLast =
    STRIP_CHAPTERS_RESET.length * (STRIP_CHAPTER_PAGES - STRIP_RESET_PAGE);
  await showPageFromOne(
    backend,
    sampleBookId(STRIP_SERIES_NUMBER, STRIP_LAST_CHAPTER),
    STRIP_CHAPTER_PAGES - (pagesLeft - leftOutsideLast),
  );
}

async function quickReadTitles(backend: FakeBackend) {
  const page = await backend.librarySeries(
    null,
    filtered({ smart: ["quickReads"] }),
  );
  return page.series.map((series) => series.title);
}

test("lists the series with under 30 minutes left at nine seconds a page as quick reads", async () => {
  expect(await titlesFor({ smart: ["quickReads"] })).toEqual([
    "Sample Series 11",
    "Sample Series 20",
    "Sample Series 21",
  ]);
});

test("lists no series that is both a quick read and forgotten while none is", async () => {
  expect(await titlesFor({ smart: ["quickReads", "forgotten"] })).toEqual([]);
});

const FORGOTTEN_NUMBER = 9;
const FORGOTTEN_TITLE = "Sample Series 09";

test("lists only the series that are quick reads and forgotten together once a forgotten series has under 30 minutes left", async () => {
  const { backend } = backendFor();
  await backend.markBooks([sampleBookId(FORGOTTEN_NUMBER, 1)], "unread");

  const both = await backend.librarySeries(
    null,
    filtered({ smart: ["quickReads", "forgotten"] }),
  );

  expect(both.series.map((series) => series.title)).toEqual([FORGOTTEN_TITLE]);
});

test("lists a series with 199 pages left as a quick read, as 199 pages take 1,791 seconds", async () => {
  const { backend } = backendFor();

  await leaveStripPagesLeft(backend, 199);

  expect(await quickReadTitles(backend)).toContain(STRIP_TITLE);
});

test("leaves out a series with 200 pages left, as 200 pages take 1,800 seconds", async () => {
  const { backend } = backendFor();

  await leaveStripPagesLeft(backend, 200);

  expect(await quickReadTitles(backend)).not.toContain(STRIP_TITLE);
});

test("leaves a series out of the quick reads once it is finished", async () => {
  const { backend } = backendFor();

  await backend.markSeriesRead([sampleSeriesId(STRIP_SERIES_NUMBER)]);

  expect(await quickReadTitles(backend)).toEqual([
    "Sample Series 11",
    "Sample Series 21",
  ]);
});

test("lists the series downloaded and finished as ready to clean up", async () => {
  expect(await titlesFor({ smart: ["readyToCleanUp"] })).toEqual([
    "Sample Series 15",
  ]);
});

test("marks the series chosen read, and puts every book back as it was on Undo", async () => {
  const { backend } = backendFor();
  const before = await backend.librarySeries(null, NEW_LIBRARY_LISTING);
  const chosen = before.series
    .filter((series) => series.unreadCount > 0)
    .slice(0, 2);

  const marked = await backend.markSeriesRead(chosen.map(({ id }) => id));
  const read = await backend.librarySeries(null, NEW_LIBRARY_LISTING);
  const again = await backend.markSeriesRead(chosen.map(({ id }) => id));
  if (marked === null) {
    throw new Error("expected an Undo receipt");
  }
  await backend.undoLibraryChange(marked);
  const after = await backend.librarySeries(null, NEW_LIBRARY_LISTING);

  expect(again).toBeNull();
  expect(
    read.series
      .filter((series) => chosen.some(({ id }) => id === series.id))
      .map((series) => series.unreadCount),
  ).toEqual([0, 0]);
  expect(after.series).toEqual(before.series);
});

test("names how many of the series asked about are in each category and carry each tag", async () => {
  const { backend } = backendFor();
  const series = [sampleSeriesId(4), sampleSeriesId(19)];

  const labels = await backend.seriesLabels(series);

  expect(labels.keepsLabels).toBe(true);
  expect(
    labels.categories
      .filter(({ holding }) => holding > 0)
      .map(({ category, holding }) => [category.name, holding]),
  ).toEqual([
    ["Reading", 2],
    ["Manga", 1],
    ["Favourites", 2],
    ["Seinen", 1],
    ["Sea stories", 2],
  ]);
  expect(labels.tags.map(({ tag, holding }) => [tag, holding])).toEqual([
    ["Slice of life", 2],
    ["Seinen", 1],
    ["Sea", 2],
    ["Letters", 2],
  ]);
});

test("puts the series in a category and a new one, tags them, and takes a tag off", async () => {
  const { backend } = backendFor();
  const series = [sampleSeriesId(2), sampleSeriesId(5)];

  await backend.labelSeries(series, {
    categoriesAdded: ["favourites"],
    categoriesRemoved: [],
    categoriesCreated: ["Holiday reads"],
    tagsAdded: ["Letters"],
    tagsRemoved: [],
  });
  await backend.labelSeries([sampleSeriesId(5)], {
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsAdded: [],
    tagsRemoved: ["Letters"],
  });
  const labels = await backend.seriesLabels(series);

  expect(
    labels.categories
      .filter(({ category }) =>
        ["Favourites", "Holiday reads"].includes(category.name),
      )
      .map(({ category, holding }) => [category.name, holding]),
  ).toEqual([
    ["Favourites", 2],
    ["Holiday reads", 2],
  ]);
  expect(labels.tags.map(({ tag, holding }) => [tag, holding])).toEqual([
    ["Letters", 1],
  ]);
  expect((await backend.libraryCategories()).map(({ name }) => name)).toContain(
    "Holiday reads",
  );
});

test("keeps source tags in the sample Series overview until a label edit removes them", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const addedTag = "Sample Lanterns";
  const removedTag = "Sea";
  const before = await backend.seriesOverview(id);

  const { tagSources } = await backend.seriesLabels([id]);
  await backend.labelSeries([id, id], {
    tagSources: tagSources ?? null,
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsAdded: [addedTag],
    tagsRemoved: [removedTag],
  });

  const overview = await backend.seriesOverview(id);
  const labels = await backend.seriesLabels([id]);
  const details = await backend.seriesDetails(id);
  const tagged = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    filter: { ...NEW_LIBRARY_LISTING.filter, tags: [addedTag] },
  });

  expect(before.tags).toContain(removedTag);
  expect(overview.tags).toEqual([
    ...before.tags.filter((tag) => tag !== removedTag),
    addedTag,
  ]);
  expect(labels.tags.map(({ tag }) => tag).toSorted()).toEqual(
    overview.tags.toSorted(),
  );
  expect(details.tags.fromFile).toContain(removedTag);
  expect(details.tags.edited).toEqual(
    before.tags.filter((tag) => tag !== removedTag),
  );
  expect(
    await saveSampleDetails(backend, id, NO_DETAIL_EDITS, ["tags"]),
  ).toEqual(expect.any(Number));
  const reset = await backend.seriesOverview(id);
  expect(reset.tags).toContain(removedTag);
  expect(reset.tags).toContain(addedTag);
  expect(tagged.series.map((series) => series.id)).toEqual([id]);
});

const NO_DETAIL_EDITS = {
  title: null,
  people: null,
  tags: null,
  summary: null,
  isMarkedAdult: false,
};

const NO_LABEL_CHANGES = {
  categoriesAdded: [],
  categoriesRemoved: [],
  categoriesCreated: [],
  tagsAdded: [],
  tagsRemoved: [],
};

async function saveSampleDetails(
  backend: FakeBackend,
  id: string,
  edits: DetailEdits,
  fields: DetailField[],
) {
  const editor = await backend.beginDetailEdit(id);
  return backend.editSeriesDetailsUndoable(id, {
    editor,
    revision: 1,
    edits,
    fields,
  });
}

test("retries the same detail submission without overwriting a later save", async () => {
  const { backend, emitted } = backendFor();
  const id = sampleSeriesId(4);
  await backend.editSeriesDetails(id, { ...NO_DETAIL_EDITS, title: "A" });
  const editor = await backend.beginDetailEdit(id);
  const submission = {
    editor,
    revision: 2,
    edits: { ...NO_DETAIL_EDITS, title: "B" },
    fields: ["title", "summary"] satisfies DetailField[],
  };
  const receipt = await backend.editSeriesDetailsUndoable(id, submission);
  expect(receipt).toEqual(expect.any(Number));
  await saveSampleDetails(backend, id, { ...NO_DETAIL_EDITS, title: "C" }, [
    "title",
  ]);

  expect(
    await backend.editSeriesDetailsUndoable(id, structuredClone(submission)),
  ).toBe(receipt);
  expect((await backend.seriesDetails(id)).title.edited).toBe("C");
  expect(emitted).toEqual([
    "library-changed",
    "library-changed",
    "library-changed",
  ]);

  for (const changed of [
    { ...submission, fields: submission.fields.toReversed() },
    { ...submission, edits: { ...submission.edits, summary: "Changed" } },
    { ...submission, revision: 1 },
    { ...submission, revision: 0 },
    { ...submission, revision: 2 ** 32 },
    { ...submission, editor: -1 },
  ]) {
    await expect(
      backend.editSeriesDetailsUndoable(id, changed),
    ).rejects.toMatchObject({
      error: { code: "detailSubmissionUnavailable" },
    });
  }
  await expect(
    backend.editSeriesDetailsUndoable(sampleSeriesId(19), submission),
  ).rejects.toMatchObject({ error: { code: "detailSubmissionUnavailable" } });

  const noChange = { ...submission, revision: 3, fields: [] };
  expect(await backend.editSeriesDetailsUndoable(id, noChange)).toBeNull();
  expect(await backend.editSeriesDetailsUndoable(id, noChange)).toBeNull();
});

test("evicts the oldest issued detail editor after opening 32 more", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const oldest = await backend.beginDetailEdit(id);
  let newest = oldest;
  for (let index = 0; index < 32; index += 1) {
    newest = await backend.beginDetailEdit(id);
  }
  const submission = { revision: 1, edits: NO_DETAIL_EDITS, fields: [] };
  await expect(
    backend.editSeriesDetailsUndoable(id, { ...submission, editor: oldest }),
  ).rejects.toMatchObject({ error: { code: "detailSubmissionUnavailable" } });
  expect(
    await backend.editSeriesDetailsUndoable(id, {
      ...submission,
      editor: newest,
    }),
  ).toBeNull();
});

test("undoes only changed detail fields and replays a successful undo without writing again", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const receipt = await saveSampleDetails(
    backend,
    id,
    { ...NO_DETAIL_EDITS, title: "Harbour", tags: ["Ignored"] },
    ["title", "summary", "title"],
  );
  if (receipt === null) {
    throw new Error("expected a detail Undo receipt");
  }
  expect((await backend.seriesDetails(id)).tags.edited).toBeNull();
  const { tagSources } = await backend.seriesLabels([id]);
  await backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    tagsRemoved: ["Sea"],
    tagSources: tagSources ?? null,
  });
  await saveSampleDetails(
    backend,
    id,
    { ...NO_DETAIL_EDITS, summary: "Later summary" },
    ["summary"],
  );

  expect(
    await Promise.all([
      backend.undoLibraryChange(receipt),
      backend.undoLibraryChange(receipt),
    ]),
  ).toEqual(["restored", "restored"]);
  const details = await backend.seriesDetails(id);
  expect(details.title.edited).toBeNull();
  expect(details.tags.edited).toEqual(["Slice of life", "Seinen", "Letters"]);
  expect(details.summary.edited).toBe("Later summary");

  await saveSampleDetails(
    backend,
    id,
    { ...NO_DETAIL_EDITS, title: "Later title" },
    ["title"],
  );
  expect(await backend.undoLibraryChange(receipt)).toBe("restored");
  expect((await backend.seriesDetails(id)).title.edited).toBe("Later title");
});

const SAMPLE_PLACEMENT = { left: 0, top: 0, width: 1_000_000 };

async function sampleCoverOf(backend: FakeBackend, id: string) {
  const { cover, hasChosenCover } = await backend.seriesOverview(id);
  return { cover, hasChosenCover };
}

test("shows a series by a page until that is undone", async () => {
  const { backend, emitted } = backendFor();
  const id = sampleSeriesId(4);
  const before = await sampleCoverOf(backend, id);
  const listed = await backend.coverPages(sampleBookId(4, 1));
  const page = listed.kind === "listed" ? listed.pages[1]?.path : undefined;
  if (page === undefined) {
    throw new Error("expected the pages of a book");
  }
  const choice = { kind: "page", page, placement: SAMPLE_PLACEMENT } as const;

  const receipt = await backend.changeSeriesCover(id, choice);
  const again = await backend.changeSeriesCover(id, choice);
  const chosen = await sampleCoverOf(backend, id);
  const tile = (
    await backend.librarySeries(null, NEW_LIBRARY_LISTING)
  ).series.find((series) => series.id === id);
  const undone = await backend.undoLibraryChange(receipt ?? 0);

  expect(before.hasChosenCover).toBe(false);
  expect(chosen.hasChosenCover).toBe(true);
  expect(chosen.cover).not.toBe(before.cover);
  expect(tile?.cover).toBe(chosen.cover);
  expect(again).toBeNull();
  expect(undone).toBe("restored");
  expect(await sampleCoverOf(backend, id)).toEqual(before);
  expect(emitted).toEqual(["library-changed", "library-changed"]);
});

test("uses a picked picture once and saves it with the details beside it", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const before = await sampleCoverOf(backend, id);
  const pick = await backend.pickCoverPicture();
  if (pick.kind !== "picked") {
    throw new Error("expected a picked picture");
  }
  const cover = {
    kind: "picture",
    picture: pick.picture.path,
    placement: SAMPLE_PLACEMENT,
  } as const;
  const submission = {
    editor: await backend.beginDetailEdit(id),
    revision: 1,
    edits: { ...NO_DETAIL_EDITS, title: "Harbour" },
    fields: ["title"] satisfies DetailField[],
    cover,
  };

  const receipt = await backend.editSeriesDetailsUndoable(id, submission);
  const replayed = await backend.editSeriesDetailsUndoable(id, submission);
  const saved = await sampleCoverOf(backend, id);
  await expect(backend.changeSeriesCover(id, cover)).rejects.toMatchObject({
    error: { code: "pickedPictureGone" },
  });
  const undone = await backend.undoLibraryChange(receipt ?? 0);

  expect(replayed).toBe(receipt);
  expect(saved.hasChosenCover).toBe(true);
  expect(undone).toBe("restored");
  expect(await sampleCoverOf(backend, id)).toEqual(before);
  expect((await backend.seriesDetails(id)).title.edited).toBeNull();
});

test.each([
  ["content=designs", 4, "pages/"],
  ["content=designs-strip", 20, "strips/"],
  ["content=designs&reader=spreads", 4, "spreads/"],
])("lists the pages %s reads for a cover", async (search, series, folder) => {
  const { backend } = backendFor(search);

  const listed = await backend.coverPages(sampleBookId(series, 1));

  const first = listed.kind === "listed" ? listed.pages[0] : undefined;
  expect(first?.path.startsWith(folder)).toBe(true);
  expect(first?.thumbnail).toBe(`thumbnails/${String(first?.path)}`);
});

test.each([
  ["", { kind: "picked", picture: { width: 1600, height: 2400 } }],
  ["pickcover=small", { kind: "picked", picture: { width: 300, height: 450 } }],
  ["pickcover=unreadable", { kind: "cannotBeOpened" }],
])("answers a pick of a cover as %s asks", async (search, answer) => {
  const { backend } = backendFor(search);

  expect(await backend.pickCoverPicture()).toMatchObject(answer);
});

test("holds the picture picked before beside the newest one alone", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const picked = [
    await backend.pickCoverPicture(),
    await backend.pickCoverPicture(),
    await backend.pickCoverPicture(),
  ].flatMap((pick) =>
    pick.kind === "picked"
      ? [
          {
            kind: "picture",
            picture: pick.picture.path,
            placement: SAMPLE_PLACEMENT,
          } as const,
        ]
      : [],
  );

  const set: string[] = [];
  for (const cover of picked) {
    const change = async () => backend.changeSeriesCover(id, cover);
    set.push(
      await change().then(
        () => "set",
        () => "gone",
      ),
    );
  }

  expect(set).toEqual(["gone", "set", "set"]);
});

test("leaves a cover alone that was changed again before its undo", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const first = await backend.pickCoverPicture();
  if (first.kind !== "picked") {
    throw new Error("expected a picked picture");
  }
  const receipt = await backend.changeSeriesCover(id, {
    kind: "picture",
    picture: first.picture.path,
    placement: SAMPLE_PLACEMENT,
  });
  await backend.changeSeriesCover(id, { kind: "original" });

  expect(await backend.undoLibraryChange(receipt ?? 0)).toBe("unavailable");
  expect((await sampleCoverOf(backend, id)).hasChosenCover).toBe(false);
});

test("wakes folder counts when a details save marks a series adult and when it is undone", async () => {
  const { backend, emitted } = backendFor();
  const id = sampleSeriesId(4);

  const receipt = await saveSampleDetails(
    backend,
    id,
    { ...NO_DETAIL_EDITS, isMarkedAdult: true },
    ["adultMark"],
  );
  const marked = emitted.filter(
    (event) => event === "folder-count-visibility-changed",
  ).length;
  await backend.undoLibraryChange(receipt ?? 0);

  expect(marked).toBe(1);
  expect(
    emitted.filter((event) => event === "folder-count-visibility-changed"),
  ).toHaveLength(2);
});

test("returns no detail Undo receipt for empty and normalized unchanged edits", async () => {
  const { backend, emitted } = backendFor();
  const id = sampleSeriesId(4);
  expect(await saveSampleDetails(backend, id, NO_DETAIL_EDITS, [])).toBeNull();
  const first = await saveSampleDetails(
    backend,
    id,
    { ...NO_DETAIL_EDITS, title: "Harbour", tags: ["Blue sea"] },
    ["title", "tags"],
  );
  expect(first).not.toBeNull();
  expect(
    await saveSampleDetails(
      backend,
      id,
      {
        ...NO_DETAIL_EDITS,
        title: " Harbour ",
        tags: ["Blue\tsea", "Blue sea"],
      },
      ["title", "tags"],
    ),
  ).toBeNull();
  expect(emitted).toEqual(["library-changed"]);
  expect(first !== null && (await backend.undoLibraryChange(first))).toBe(
    "restored",
  );
});

test("rejects the whole detail Undo after a field changes away and back", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const original = { ...NO_DETAIL_EDITS, title: "Harbour", summary: "Letters" };
  const receipt = await saveSampleDetails(backend, id, original, [
    "title",
    "summary",
  ]);
  if (receipt === null) {
    throw new Error("expected a detail Undo receipt");
  }
  await backend.editSeriesDetails(id, { ...original, title: "Coast" });
  await backend.editSeriesDetails(id, original);

  expect(await backend.undoLibraryChange(receipt)).toBe("unavailable");
  const details = await backend.seriesDetails(id);
  expect(details.title.edited).toBe("Harbour");
  expect(details.summary.edited).toBe("Letters");
});

test("leaves labels untouched when a batch includes a missing series", async () => {
  const { backend, emitted } = backendFor();
  const id = sampleSeriesId(4);
  const before = await backend.seriesLabels([id]);

  await expect(
    backend.labelSeries([id, sampleSeriesId(999)], {
      ...NO_LABEL_CHANGES,
      categoriesCreated: ["Failed batch"],
      tagsAdded: ["Failed batch"],
      tagsRemoved: ["Sea"],
    }),
  ).rejects.toThrow(CommandFailure);

  expect(await backend.seriesLabels([id])).toEqual(before);
  expect(emitted).toEqual([]);
});

test("refuses a removal from a stale tag snapshot and applies none of the save", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const { tagSources } = await backend.seriesLabels([id]);
  await backend.editSeriesDetails(id, { ...NO_DETAIL_EDITS, tags: ["Sea"] });
  const before = await backend.seriesLabels([id]);

  const saved = backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    categoriesCreated: ["Stale category"],
    tagsAdded: ["Stale tag"],
    tagsRemoved: ["Sea"],
    tagSources: tagSources ?? null,
  });

  await expect(saved).rejects.toMatchObject({ error: { code: "tagsChanged" } });
  expect(await backend.seriesLabels([id])).toEqual(before);
});

test("refuses stale file and personal tag snapshots and removes from a current one", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const names = async () => (await backend.seriesOverview(id)).tags;
  await backend.labelSeries([id], { ...NO_LABEL_CHANGES, tagsAdded: ["Sea"] });
  const staleMetadata = (await backend.seriesLabels([id])).tagSources;
  await backend.editSeriesDetails(id, {
    ...NO_DETAIL_EDITS,
    tags: ["Sea", " Blue\twater "],
  });
  const edited = await backend.seriesLabels([id]);
  await expect(
    backend.labelSeries([id], {
      ...NO_LABEL_CHANGES,
      tagsRemoved: [" SEA "],
      tagSources: staleMetadata ?? null,
    }),
  ).rejects.toMatchObject({ error: { code: "tagsChanged" } });
  expect(await backend.seriesLabels([id])).toEqual(edited);

  const staleMembership = edited.tagSources;
  await backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    tagsRemoved: ["sea"],
  });
  await backend.labelSeries([id], { ...NO_LABEL_CHANGES, tagsAdded: ["Sea"] });
  const readded = await backend.seriesLabels([id]);
  await expect(
    backend.labelSeries([id], {
      ...NO_LABEL_CHANGES,
      tagsRemoved: [" sEa "],
      tagSources: staleMembership ?? null,
    }),
  ).rejects.toMatchObject({ error: { code: "tagsChanged" } });
  expect(await backend.seriesLabels([id])).toEqual(readded);

  await backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    tagsRemoved: [" sEa "],
    tagSources: readded.tagSources ?? null,
  });
  expect(await names()).not.toContain("Sea");
});

test("rejects a tag snapshot sent for several distinct series before editing labels", async () => {
  const { backend, emitted } = backendFor();
  const id = sampleSeriesId(4);
  const other = sampleSeriesId(19);
  const before = await backend.seriesLabels([id]);
  const otherBefore = await backend.seriesLabels([other]);

  await expect(
    backend.labelSeries([id, other, id], {
      ...NO_LABEL_CHANGES,
      tagSources: before.tagSources ?? null,
      categoriesCreated: ["Rejected category"],
      tagsAdded: ["Rejected tag"],
      tagsRemoved: ["Sea"],
    }),
  ).rejects.toThrow(CommandFailure);

  expect(await backend.seriesLabels([id])).toEqual(before);
  expect(await backend.seriesLabels([other])).toEqual(otherBefore);
  expect(emitted).toEqual([]);
});

test("refuses tag source versions issued for another series", async () => {
  const { backend } = backendFor();
  const origin = sampleSeriesId(4);
  const target = sampleSeriesId(19);
  await backend.labelSeries([origin, target], {
    ...NO_LABEL_CHANGES,
    tagsAdded: ["Sea"],
  });
  const originSources = (await backend.seriesLabels([origin])).tagSources;
  const before = await backend.seriesLabels([target]);
  expect(Object.keys(before.tagSources?.personal ?? {})).toEqual(
    Object.keys(originSources?.personal ?? {}),
  );

  await expect(
    backend.labelSeries([target], {
      ...NO_LABEL_CHANGES,
      tagSources: originSources ?? null,
      tagsRemoved: ["Sea"],
    }),
  ).rejects.toMatchObject({ error: { code: "tagsChanged" } });

  expect(await backend.seriesLabels([target])).toEqual(before);
  expect((await backend.seriesDetails(target)).tags.edited).toBeNull();
});

test("keeps personal tag identity through a rename and invalidates old observations", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  await backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    tagsAdded: ["Lantern"],
  });
  const before = (await backend.seriesLabels([id])).tagSources;
  await backend.renameLibraryTag("Lantern", "Lamp");
  const after = (await backend.seriesLabels([id])).tagSources;
  const identities = Object.keys(before?.personal ?? {});
  expect(identities).toHaveLength(1);
  expect(identities).not.toContain("lantern");
  expect(Object.keys(after?.personal ?? {})).toEqual(identities);
  expect(before?.personal).not.toEqual(after?.personal);

  await expect(
    backend.labelSeries([id], {
      ...NO_LABEL_CHANGES,
      tagSources: before ?? null,
      tagsRemoved: ["lamp"],
    }),
  ).rejects.toMatchObject({ error: { code: "tagsChanged" } });
  expect((await backend.seriesOverview(id)).tags).toContain("Lamp");
  await backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    tagSources: after ?? null,
    tagsRemoved: ["lamp"],
  });
  expect((await backend.seriesOverview(id)).tags).not.toContain("Lamp");
});

test("removes a file tag by a spelling that differs only by case folding", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  await backend.editSeriesDetails(id, {
    ...NO_DETAIL_EDITS,
    tags: ["Straße", "Sea"],
  });
  const { tagSources } = await backend.seriesLabels([id]);

  await backend.labelSeries([id], {
    ...NO_LABEL_CHANGES,
    tagsRemoved: ["STRASSE"],
    tagSources: tagSources ?? null,
  });

  expect((await backend.seriesOverview(id)).tags).toEqual(["Sea"]);
});

test("offers one filter choice for tag spellings across visible series", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const other = sampleSeriesId(19);
  await backend.editSeriesDetails(other, { ...NO_DETAIL_EDITS, tags: ["SEA"] });

  const choices = await backend.libraryFilterChoices();
  expect(choices.tags.filter((tag) => tag.toLowerCase() === "sea")).toEqual([
    "SEA",
  ]);
  expect(choices.tagAliases?.Sea).toBe("SEA");
  expect(choices.tagAliases?.SEA).toBeUndefined();
  const listing = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    filter: { ...NEW_LIBRARY_LISTING.filter, tags: ["  sea  "] },
  });
  expect(listing.series.map(({ id }) => id)).toEqual(
    expect.arrayContaining([id, other]),
  );
});

test("removes only personal memberships from a bulk label write", async () => {
  const { backend } = backendFor();
  const id = sampleSeriesId(4);
  const ids = [id, sampleSeriesId(19)];
  await backend.labelSeries(ids, { ...NO_LABEL_CHANGES, tagsAdded: ["Sea"] });
  expect((await backend.seriesLabels(ids)).tagSources).toBeNull();

  await backend.labelSeries(ids, {
    ...NO_LABEL_CHANGES,
    tagSources: null,
    tagsRemoved: [" sea "],
  });

  for (const series of ids) {
    expect((await backend.seriesOverview(series)).tags).toContain("Sea");
    expect((await backend.seriesDetails(series)).tags.edited).toBeNull();
    expect((await backend.seriesLabels([series])).tagSources?.personal).toEqual(
      {},
    );
  }
});

test("marks the series rated 18+ as adult while age ratings count, and none once they don't", async () => {
  const { backend } = backendFor();
  const adultTitles = async () =>
    (await backend.librarySeries(null, NEWEST_FIRST)).series
      .filter((series) => series.isAdult)
      .map((series) => series.title);

  const rated = await adultTitles();
  await backend.setLibraryAdultContent({
    treatment: "show",
    countsAgeRatings: false,
  });

  expect([rated, await adultTitles()]).toEqual([
    ["Sample Series 13", "Sample Series 17"],
    [],
  ]);
});

test("leaves adult series out of the list, its count and search once they're hidden", async () => {
  const { backend } = backendFor();
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: true,
  });

  const page = await backend.librarySeries(null, NEWEST_FIRST);
  const found = await listedBy(backend, {
    text: "Sample Series 1",
    filter: NEWEST_FIRST.filter,
  });

  expect(page.series.map((series) => series.title)).not.toContain(
    "Sample Series 13",
  );
  expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(19);
  expect(found.series.map((series) => series.title)).not.toContain(
    "Sample Series 17",
  );
});

const ADULT_TITLES = ["Sample Series 13", "Sample Series 17"];

async function listedTitles(backend: ReturnType<typeof backendFor>["backend"]) {
  const page = await backend.librarySeries(null, NEWEST_FIRST);
  return page.series.map((series) => series.title);
}

const HIDING_WAYS = [
  {
    way: "screenshot mode is on",
    hide: async (backend: FakeBackend) => {
      await backend.setScreenshotMode(true);
    },
    show: async (backend: FakeBackend) => {
      await backend.setScreenshotMode(false);
    },
  },
  {
    way: "18+ content is set to Hide",
    hide: async (backend: FakeBackend) => {
      await backend.setLibraryAdultContent({
        treatment: "hide",
        countsAgeRatings: true,
      });
    },
    show: async (backend: FakeBackend) => {
      await backend.setLibraryAdultContent({
        treatment: "show",
        countsAgeRatings: true,
      });
    },
  },
];

test.each(HIDING_WAYS)(
  "leaves the adult series out of every list and count while $way, and brings them back after",
  async ({ hide, show }) => {
    const { backend } = backendFor();
    const everything = { kind: "everything" } as const;
    const before = {
      listed: await listedTitles(backend),
      count: await backend.librarySeriesCount(NEWEST_FIRST.filter),
      history: (await backend.readingHistory(null, everything)).entries,
      historySeries: await backend.historySeries(),
    };

    await hide(backend);
    const hidden = {
      listed: await listedTitles(backend),
      count: await backend.librarySeriesCount(NEWEST_FIRST.filter),
      history: (await backend.readingHistory(null, everything)).entries,
      historySeries: await backend.historySeries(),
      found: (
        await listedBy(backend, {
          text: "Sample Series 1",
          filter: NEWEST_FIRST.filter,
        })
      ).series.map((series) => series.title),
      foundCount: await backend.librarySearchCount({
        text: "Sample Series 1",
        filter: NEWEST_FIRST.filter,
      }),
    };
    await show(backend);

    expect(ADULT_TITLES.every((title) => before.listed.includes(title))).toBe(
      true,
    );
    expect(
      ADULT_TITLES.every((title) =>
        before.historySeries.some((series) => series.title === title),
      ),
    ).toBe(true);
    expect(
      hidden.listed.filter((title) => ADULT_TITLES.includes(title)),
    ).toEqual([]);
    expect(hidden.count).toBe(hidden.listed.length);
    expect(hidden.foundCount).toBe(hidden.found.length);
    expect(hidden.found).not.toContain("Sample Series 17");
    expect(
      [
        ...hidden.history.map(({ seriesTitle }) => seriesTitle),
        ...hidden.historySeries.map(({ title }) => title),
      ].filter((title) => ADULT_TITLES.includes(title)),
    ).toEqual([]);
    expect(await listedTitles(backend)).toEqual(before.listed);
    expect(await backend.librarySeriesCount(NEWEST_FIRST.filter)).toBe(
      before.count,
    );
    expect((await backend.readingHistory(null, everything)).entries).toEqual(
      before.history,
    );
  },
);

test("reports whether screenshot mode is on and leaves the stored adult setting alone", async () => {
  const { backend } = backendFor();
  const stored = await backend.libraryAdultContent();

  const off = await backend.getScreenshotMode();
  await backend.setScreenshotMode(true);

  expect([off, await backend.getScreenshotMode()]).toEqual([false, true]);
  expect(await backend.libraryAdultContent()).toEqual(stored);
});

test.each(HIDING_WAYS)(
  "counts the writers, folder groups and creator series the same way as their lists while $way",
  async ({ hide }) => {
    const { backend } = backendFor();
    await hide(backend);

    const groups = (await backend.folderGroups(null)).groups;
    const groupCounts = groups.reduce(
      (sum, { seriesCount }) => sum + seriesCount,
      0,
    );
    const writers = (await backend.libraryWriters(null)).writers;
    const writerLists = await Promise.all(
      writers.map(async ({ name }) => ({
        name,
        counted: await backend.writerSeriesCount(name, NEWEST_FIRST.filter),
        listed: (await backend.writerSeries(name, null, NEWEST_FIRST)).series
          .length,
      })),
    );

    expect(groupCounts).toBe(
      await backend.librarySeriesCount(NEWEST_FIRST.filter),
    );
    expect(
      writerLists.filter(({ counted, listed }) => counted !== listed),
    ).toEqual([]);
    expect(writers.every(({ seriesCount }) => seriesCount > 0)).toBe(true);
  },
);

const MARKED_BY_HAND = {
  title: null,
  people: null,
  summary: null,
  isMarkedAdult: true,
} as const;

test.each(HIDING_WAYS)(
  "counts and offers only the tags, and relates only the series, left shown while $way",
  async ({ hide }) => {
    const { backend } = backendFor();
    await backend.editSeriesDetails(sampleSeriesId(7), {
      ...MARKED_BY_HAND,
      tags: ["Hidden only"],
    });
    const before = {
      tags: (await backend.libraryTags()).map(({ name }) => name),
      offered: (await backend.libraryFilterChoices()).tags,
      related: (await backend.seriesOverview(sampleSeriesId(4))).related.map(
        ({ title }) => title,
      ),
    };

    await hide(backend);
    const after = {
      tags: await backend.libraryTags(),
      offered: await backend.libraryFilterChoices(),
      related: (await backend.seriesOverview(sampleSeriesId(4))).related.map(
        ({ title }) => title,
      ),
    };

    expect(before.tags).toContain("Hidden only");
    expect(before.offered).toContain("Hidden only");
    expect(before.related).toContain("Sample Series 07");
    expect(after.tags.map(({ name }) => name)).not.toContain("Hidden only");
    expect(after.offered.tags).not.toContain("Hidden only");
    expect(after.offered.ratesAdult).toBe(false);
    expect(after.related).not.toContain("Sample Series 07");
    for (const { name, seriesCount } of after.tags) {
      expect(
        await backend.librarySeriesCount({
          ...NEWEST_FIRST.filter,
          tags: [name],
        }),
      ).toBe(seriesCount);
    }
  },
);

test.each(HIDING_WAYS)(
  "gives no sessions or summary for a book of a series hidden while $way",
  async ({ hide }) => {
    const { backend } = backendFor();
    await backend.editSeriesDetails(sampleSeriesId(11), {
      ...MARKED_BY_HAND,
      tags: null,
    });
    const read = (
      await backend.readingHistory(null, { kind: "everything" })
    ).entries.find(({ seriesTitle }) => seriesTitle === "Sample Series 11");
    if (read === undefined) {
      throw new Error("the sample has read nothing of series 11");
    }

    const shown = [
      await backend.bookSessions(read.book),
      await backend.readingSummary(read.book),
    ];
    await hide(backend);
    const hidden = [
      await backend.bookSessions(read.book),
      await backend.readingSummary(read.book),
    ];

    expect(shown.every((found) => found !== null)).toBe(true);
    expect(hidden).toEqual([null, null]);
  },
);

test("says the library changed when 18+ content changes, and not when it stays as it is", async () => {
  const { backend, emitted } = backendFor();
  const hidden = { treatment: "hide", countsAgeRatings: true } as const;

  await backend.setLibraryAdultContent(hidden);
  await backend.setLibraryAdultContent(hidden);
  await backend.setLibraryAdultContent({ ...hidden, treatment: "show" });

  expect(emitted.filter((event) => event === "library-changed")).toHaveLength(
    2,
  );
});

test("ignores a chosen 18+ Only filter and offers no 18+ choice while 18+ content is set to Hide", async () => {
  const { backend } = backendFor();
  const onlyAdult = { ...NEWEST_FIRST.filter, adult: "only" } as const;
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: true,
  });

  const listed = (
    await backend.librarySeries(null, { ...NEWEST_FIRST, filter: onlyAdult })
  ).series.map((series) => series.title);

  expect(listed).toEqual(await listedTitles(backend));
  expect(listed.filter((title) => ADULT_TITLES.includes(title))).toEqual([]);
  expect(await backend.librarySeriesCount(onlyAdult)).toBe(listed.length);
  expect((await backend.libraryFilterChoices()).ratesAdult).toBe(false);
});

test("remembers the choice for adult content", async () => {
  const { backend } = backendFor();
  const blurred = { treatment: "blur", countsAgeRatings: false } as const;

  await backend.setLibraryAdultContent(blurred);

  expect(await backend.libraryAdultContent()).toEqual(blurred);
});

test("lists every series in the sample's folder, and none in another", async () => {
  const { backend } = backendFor();
  const { folders } = await backend.libraryFolders(null);
  const folder = folders.find(({ kind }) => kind === "linked")?.id;
  if (folder === undefined) {
    throw new Error("the sample library links no folder");
  }

  const page = await backend.folderSeries(folder, null, NEWEST_FIRST);
  const count = await backend.folderSeriesCount(folder, NEWEST_FIRST.filter);
  const elsewhere = await backend.folderSeries(
    "another-folder",
    null,
    NEWEST_FIRST,
  );

  expect([page.series.length, count, elsewhere.series]).toEqual([21, 21, []]);
});

test("groups the sample's series in its folder, but for a writer's folder holding two", async () => {
  const { backend } = backendFor();

  const page = await backend.folderGroups(null);
  const total = await backend.folderSeriesCount(
    page.groups[0]?.folder ?? "",
    NEWEST_FIRST.filter,
  );

  expect(
    page.groups.map(({ folderName, path, seriesCount }) => ({
      folderName,
      path,
      seriesCount,
    })),
  ).toEqual([
    { folderName: "Sample Comics", path: [], seriesCount: total - 2 },
    { folderName: "Sample Comics", path: ["Author A"], seriesCount: 2 },
  ]);
});

test("lists and counts the series in the writer's folder, and none in another group", async () => {
  const { backend } = backendFor();
  const { groups } = await backend.folderGroups(null);
  const writerGroup = groups.find(({ path }) => path.length > 0)?.id;
  if (writerGroup === undefined) {
    throw new Error("the sample library groups no series in a writer's folder");
  }

  const page = await backend.folderGroupSeries(writerGroup, null, NEWEST_FIRST);
  const count = await backend.folderGroupSeriesCount(
    writerGroup,
    NEWEST_FIRST.filter,
  );
  const elsewhere = await backend.folderGroupSeries(
    "another-group",
    null,
    NEWEST_FIRST,
  );

  expect([
    page.series.map(({ title }) => title),
    count,
    elsewhere.series,
  ]).toEqual([["Sample Series 01", "Sample Series 04"], 2, []]);
});

test("lists the sample's writers with their series, leaving out those who only draw", async () => {
  const { backend } = backendFor();

  const page = await backend.libraryWriters(null);

  expect(page).toEqual({
    writers: [
      { name: "Author A", seriesCount: 5 },
      { name: "Author B", seriesCount: 1 },
    ],
    next: null,
  });
});

test("leaves out the writers and series hidden with their missing folder", async () => {
  const { backend } = backendFor("?missing=folder");
  await backend.editSeriesDetails(sampleSeriesId(6), {
    title: null,
    people: [
      { name: "Author A", roles: ["writer"] },
      { name: "Author E", roles: ["writer"] },
    ],
    tags: null,
    summary: null,
    isMarkedAdult: false,
  });

  const page = await backend.libraryWriters(null);

  expect(page.writers).toEqual([
    { name: "Author A", seriesCount: 4 },
    { name: "Author B", seriesCount: 1 },
  ]);
});

test("lists and counts the series naming a writer, and none for an artist", async () => {
  const { backend } = backendFor();

  const byB = await backend.writerSeries("Author B", null, NEWEST_FIRST);
  const countByA = await backend.writerSeriesCount(
    "Author A",
    NEWEST_FIRST.filter,
  );
  const byC = await backend.writerSeries("Author C", null, NEWEST_FIRST);

  expect([byB.series.map(({ title }) => title), countByA, byC.series]).toEqual([
    [LONG_TITLE],
    5,
    [],
  ]);
});

test("lists and counts the series whose files name no writer", async () => {
  const { backend } = backendFor();

  const unnamed = await backend.writerlessSeries(null, NEWEST_FIRST);
  const count = await backend.writerlessSeriesCount(NEWEST_FIRST.filter);

  expect(count).toBe(16);
  expect(unnamed.series.map(({ title }) => title)).toContain(
    "Sample Series 02",
  );
  expect(unnamed.series.map(({ title }) => title)).not.toContain(
    "Sample Series 01",
  );
});

test("takes a series out of the unnamed group once its details name a writer", async () => {
  const { backend } = backendFor();
  await backend.editSeriesDetails(sampleSeriesId(2), {
    title: null,
    people: [{ name: "Author E", roles: ["writer"] }],
    tags: null,
    summary: null,
    isMarkedAdult: false,
  });

  const unnamed = await backend.writerlessSeries(null, NEWEST_FIRST);
  const count = await backend.writerlessSeriesCount(NEWEST_FIRST.filter);

  expect(count).toBe(15);
  expect(unnamed.series.map(({ title }) => title)).not.toContain(
    "Sample Series 02",
  );
});

test("lists every tag the sample's series carry, with how many carry each", async () => {
  const { backend } = backendFor();

  const tags = await backend.libraryTags();

  expect(tags.find((tag) => tag.name === "Seinen")).toEqual({
    name: "Seinen",
    seriesCount: 1,
  });
});

test("renames a tag on every series carrying it", async () => {
  const { backend } = backendFor();

  await backend.renameLibraryTag("Seinen", "Grown-up");
  const names = (await backend.libraryTags()).map((tag) => tag.name);

  expect([names.includes("Seinen"), names.includes("Grown-up")]).toEqual([
    false,
    true,
  ]);
});

test("carries memberships added after an in-place tag rename back under the original name on Undo", async () => {
  const { backend } = backendFor();
  const receipt = await backend.renameLibraryTagUndoable("Seinen", "Grown-up");
  if (receipt === null) {
    throw new Error("expected an Undo receipt");
  }
  await backend.labelSeries([sampleSeriesId(3)], {
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsAdded: ["Grown-up"],
    tagsRemoved: [],
  });

  expect(await backend.undoLibraryChange(receipt)).toBe("restored");

  const tags = await backend.libraryTags();
  expect(tags.find(({ name }) => name === "Seinen")?.seriesCount).toBe(2);
  expect(tags.some(({ name }) => name === "Grown-up")).toBe(false);
});

test("refuses an old tag Undo after its name is merged away and given to a new tag", async () => {
  const { backend } = backendFor();
  const original = sampleSeriesId(3);
  const other = sampleSeriesId(5);
  const withoutOtherLabels = {
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsRemoved: [],
  };
  await backend.labelSeries([original], {
    ...withoutOtherLabels,
    tagsAdded: ["Sea"],
  });
  await backend.labelSeries([original], {
    ...withoutOtherLabels,
    tagsAdded: ["Letters"],
  });
  const first = await backend.renameLibraryTagUndoable("Sea", "Ocean");
  if (first === null) {
    throw new Error("expected the first Undo receipt");
  }
  await backend.renameLibraryTagUndoable("Ocean", "Letters");
  await backend.labelSeries([other], {
    ...withoutOtherLabels,
    tagsAdded: ["Ocean"],
  });

  expect(await backend.undoLibraryChange(first)).toBe("unavailable");

  const originalLabels = (await backend.seriesLabels([original])).tags;
  const otherLabels = (await backend.seriesLabels([other])).tags;
  expect(originalLabels).toContainEqual({ tag: "Letters", holding: 1 });
  expect(otherLabels).toContainEqual({ tag: "Ocean", holding: 1 });
  expect((await backend.libraryTags()).some(({ name }) => name === "Sea")).toBe(
    false,
  );
});

test("removes a tag from every series, naming them so it can go back", async () => {
  const { backend } = backendFor();

  const held = await backend.removeLibraryTag("Seinen");
  if (held === null) {
    throw new Error("expected the tag to be there");
  }
  await backend.labelSeries(held, {
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsAdded: ["Seinen"],
    tagsRemoved: [],
  });

  expect([
    held,
    (await backend.libraryTags()).some((tag) => tag.name === "Seinen"),
  ]).toEqual([[sampleSeriesId(4)], true]);
});

test("tells that a tag removed a second time is no longer there", async () => {
  const { backend } = backendFor();
  await backend.removeLibraryTag("Seinen");

  expect(await backend.removeLibraryTag("Seinen")).toBeNull();
});

test("refuses an old category Undo after two later renames return to the same name", async () => {
  const { backend } = backendFor();
  const category = (await backend.libraryCategories()).find(
    ({ name }) => name === "Reading",
  );
  if (category === undefined) {
    throw new Error("expected the Reading category");
  }
  const first = await backend.renameLibraryCategoryUndoable(
    category.id,
    "Fresh",
  );
  if (first.kind !== "renamed") {
    throw new Error("expected the first Undo receipt");
  }
  await backend.renameLibraryCategory(category.id, "Newer");
  await backend.renameLibraryCategoryUndoable(category.id, "Fresh");

  expect(await backend.undoLibraryChange(first.undo)).toBe("unavailable");

  expect(
    (await backend.libraryCategories()).find(({ id }) => id === category.id)
      ?.name,
  ).toBe("Fresh");
});

test("renames a category, refusing a name another category has", async () => {
  const { backend } = backendFor();
  const plan = "plan-to-read";

  const taken = await backend.renameLibraryCategory(plan, "manga");
  const renamed = await backend.renameLibraryCategory(plan, " Later ");
  const names = (await backend.libraryCategories()).map(({ name }) => name);

  expect([taken.kind, renamed.kind]).toEqual(["nameTaken", "renamed"]);
  expect(names).toContain("Later");
  expect(names).not.toContain("Plan to read");
});

test("deletes a category and leaves its series in the library", async () => {
  const { backend } = backendFor();
  const manga = "manga";
  const before = await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter);

  await backend.removeLibraryCategory(manga);

  expect(
    (await backend.libraryCategories()).some(({ id }) => id === manga),
  ).toBe(false);
  expect(await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter)).toBe(
    before,
  );
  expect(
    (await backend.renameLibraryCategory(manga, "Comics again")).kind,
  ).toBe("gone");
});

test("refuses an empty name before saying a category has gone, as the core does", async () => {
  const { backend } = backendFor();
  await backend.removeLibraryCategory("manga");

  const renamed = await backend.renameLibraryCategory("manga", "  ");

  expect(renamed.kind).toBe("nameEmpty");
});

test("lists the series read last first, then those never read", async () => {
  const { backend } = backendFor();
  const history = await backend.readingHistory(null, { kind: "everything" });
  const readTitles = new Set(history.entries.map((entry) => entry.seriesTitle));

  const page = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    sort: { by: "lastRead", direction: "descending" },
  });

  const titles = page.series.map((series) => series.title);
  expect(new Set(titles.slice(0, readTitles.size))).toEqual(readTitles);
});

test("lists the series that gained a book last first, then the rest newest first", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    sort: { by: "lastUpdated", direction: "descending" },
  });

  expect(page.series.slice(0, 5).map((series) => series.title)).toEqual([
    "Sample Series 04",
    "Sample Series 01",
    "Sample Series 02",
    LONG_TITLE,
    "Sample Series 03",
  ]);
});

test("lists the series with the most unread books first", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    sort: { by: "unreadCount", direction: "descending" },
  });

  const unreadCounts = page.series.map((series) => series.unreadCount);
  expect(unreadCounts).toEqual(
    unreadCounts.toSorted((one, other) => other - one),
  );
  expect(unreadCounts[0]).toBeGreaterThan(unreadCounts.at(-1) ?? 0);
});

test("lists the series quickest to finish first", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySeries(null, {
    ...NEW_LIBRARY_LISTING,
    sort: { by: "timeLeft", direction: "ascending" },
  });

  const secondsLeft = await Promise.all(
    page.series.map(
      async (series) =>
        (await backend.seriesOverview(series.id)).secondsLeft ?? 0,
    ),
  );
  expect(secondsLeft).toEqual(
    secondsLeft.toSorted((one, other) => one - other),
  );
  expect(secondsLeft.at(-1)).toBeGreaterThan(secondsLeft[0] ?? 0);
});

test("starts the library's tabs with All shown and New chapters hidden", async () => {
  const { backend } = backendFor();

  expect(await backend.libraryTabs()).toEqual(NEW_LIBRARY_TABS);
});

test("remembers the library's tabs as they were set", async () => {
  const { backend } = backendFor();
  const tabs = NEW_LIBRARY_TABS.toReversed().map((tab) => ({
    ...tab,
    isHidden: false,
  }));

  await backend.setLibraryTabs(tabs);

  expect(await backend.libraryTabs()).toEqual(tabs);
});

test("starts with the app lock off, waiting a minute", async () => {
  const { backend } = backendFor("platform=android");

  expect(await backend.appLock()).toEqual(NEW_APP_LOCK);
});

test("keeps the app lock's delay once it is turned off again", async () => {
  const { backend } = backendFor("platform=android");
  await backend.turnAppLockOn("Turn on app lock");
  await backend.chooseLockAfter("fiveMinutes");

  await backend.turnAppLockOff();

  expect(await backend.appLock()).toEqual({
    ...NEW_APP_LOCK,
    lockAfter: "fiveMinutes",
  });
});

test("offers no app lock off Android", async () => {
  const { backend } = backendFor("platform=ios");

  const reading = (async () => backend.appLock())();

  await expect(reading).rejects.toMatchObject({
    error: { code: "appLockUnavailable" },
  });
});

test("suggests the words of a chapter title close to a search, naming its series", async () => {
  const { backend } = backendFor();

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("harbor gat"),
      "seriesAndChapters",
    ),
  ).toEqual({
    text: "harbour gate",
    chapterOf: LONG_TITLE,
  });
});

test("suggests nothing for a chapter title typed exactly", async () => {
  const { backend } = backendFor();

  const suggested = [];
  for (const text of ["volume 2", "arrival", "harbour gate"]) {
    suggested.push(
      await backend.librarySpellingSuggestion(
        chapterSearch(text),
        "seriesAndChapters",
      ),
    );
  }

  expect(suggested).toEqual([null, null, null]);
});

test("suggests no chapter title where the search lists series alone", async () => {
  const { backend } = backendFor();

  const suggested = [];
  for (const text of ["harbor gat", "volume 2"]) {
    suggested.push(
      await backend.librarySpellingSuggestion(chapterSearch(text), "series"),
    );
  }

  expect(suggested).toEqual([null, null]);
});

test("suggests no title the search's filter leaves out", async () => {
  const { backend } = backendFor();
  const suggested = [];

  for (const text of ["smaple", "harbor gat"]) {
    suggested.push(
      await backend.librarySpellingSuggestion(
        chapterSearch(text, { tags: ["No such tag"] }),
        "seriesAndChapters",
      ),
    );
  }

  expect(suggested).toEqual([null, null]);
});

test("suggests the words of a series title close to a search", async () => {
  const { backend } = backendFor();

  const suggested = [];
  for (const listed of ["seriesAndChapters", "series"] as const) {
    suggested.push(
      await backend.librarySpellingSuggestion(chapterSearch("smaple"), listed),
    );
  }

  expect(suggested).toEqual([
    { text: "sample", chapterOf: null },
    { text: "sample", chapterOf: null },
  ]);
});

test("suggests nothing for a search close to no title", async () => {
  const { backend } = backendFor();

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("quixotic"),
      "seriesAndChapters",
    ),
  ).toBeNull();
});

test("hides the series of a missing folder, saying how many", async () => {
  const { backend } = backendFor("?missing=folder");
  const every = await backendFor().backend.librarySeriesCount(
    NEW_LIBRARY_LISTING.filter,
  );

  const [missing] = await backend.missingLibraryFolders();

  expect([
    missing?.folder.name,
    missing?.problem.kind,
    missing?.hiddenSeries,
    missing?.isShownAnyway,
    every - (await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter)),
    await backend.libraryHiddenSeriesCount(),
  ]).toEqual(["Comics", "missing", 6, false, 6, 6]);
});

test("shows the series of a missing folder once asked", async () => {
  const { backend } = backendFor("?missing=folder");
  const [missing] = await backend.missingLibraryFolders();

  await backend.showMissingLibraryFolder(missing?.folder.id ?? "", true);

  const [shown] = await backend.missingLibraryFolders();
  expect([
    shown?.isShownAnyway,
    await backend.libraryHiddenSeriesCount(),
  ]).toEqual([true, 0]);
});

async function connectionOfSeriesThree(backend: FakeBackend) {
  const page = await backend.librarySeries(null, NEWEST_FIRST);
  return page.series.find((series) => series.title === "Sample Series 03")
    ?.isConnected;
}

test("lists the series of a missing folder shown anyway as not connected", async () => {
  const { backend } = backendFor("?missing=folder");
  const [missing] = await backend.missingLibraryFolders();
  const hidden = await connectionOfSeriesThree(backend);

  await backend.showMissingLibraryFolder(missing?.folder.id ?? "", true);

  expect([hidden, await connectionOfSeriesThree(backend)]).toEqual([
    undefined,
    false,
  ]);
});

async function connectionsOfSeries(backend: FakeBackend, number: number) {
  const series = sampleSeriesId(number);
  const overview = await backend.seriesOverview(series);
  const page = await backend.seriesBooks(
    series,
    { shown: "all", direction: "ascending" },
    null,
  );
  return [
    overview.connection,
    new Set(page.books.map((book) => book.file.kind)),
  ];
}

test("tells a series of a missing folder and its books apart from one connected with a missing file", async () => {
  const { backend } = backendFor("?missing=folder");

  expect([
    await connectionsOfSeries(backend, 3),
    await connectionsOfSeries(backend, 4),
  ]).toEqual([
    [{ kind: "notConnected" }, new Set(["notConnected"])],
    [{ kind: "connected" }, new Set(["present", "missing"])],
  ]);
});

test("finds the missing folder of a series and a book only while they aren't connected", async () => {
  const { backend } = backendFor("?missing=folder");

  const found = await Promise.all([
    backend.seriesMissingFolder(sampleSeriesId(3)),
    backend.bookMissingFolder(sampleBookId(3, 1)),
    backend.seriesMissingFolder(sampleSeriesId(4)),
    backend.bookMissingFolder(sampleBookId(4, 1)),
  ]);

  expect(found.map((missing) => missing?.folder.name ?? null)).toEqual([
    "Comics",
    "Comics",
    null,
    null,
  ]);
});

test("finds no missing folder for a series or a book the library doesn't hold", async () => {
  const { backend } = backendFor("?missing=folder");

  const found = await Promise.all([
    backend.seriesMissingFolder(sampleSeriesId(999)),
    backend.bookMissingFolder(sampleBookId(999, 1)),
  ]);

  expect(found).toEqual([null, null]);
});

test("lists the series of a folder found again as connected", async () => {
  const { backend } = backendFor("?missing=folder");
  const [missing] = await backend.missingLibraryFolders();
  await backend.showMissingLibraryFolder(missing?.folder.id ?? "", true);

  await backend.relocateLibraryFolder(missing?.folder.id ?? "");

  expect(await connectionOfSeriesThree(backend)).toBe(true);
});

test("finds a missing folder again where it went", async () => {
  const { backend } = backendFor("?missing=folder");
  const [missing] = await backend.missingLibraryFolders();

  await backend.relocateLibraryFolder(missing?.folder.id ?? "");

  expect([
    await backend.missingLibraryFolders(),
    await backend.libraryHiddenSeriesCount(),
  ]).toEqual([[], 0]);
});

test("signs in to a share that wants it, which brings it back", async () => {
  const { backend } = backendFor("?missing=sign-in");
  const [missing] = await backend.missingLibraryFolders();

  const signedIn = await backend.signInToLibraryFolder(
    missing?.folder.id ?? "",
  );

  expect([
    signedIn,
    await backend.missingLibraryFolders(),
    await backend.libraryHiddenSeriesCount(),
  ]).toEqual(["signedIn", [], 0]);
});

test("cancels or fails a sign-in once asked, leaving the share missing", async () => {
  const outcomes = await Promise.all(
    ["cancelled", "failed"].map(async (signIn) => {
      const { backend } = backendFor(`?missing=sign-in&signin=${signIn}`);
      const [missing] = await backend.missingLibraryFolders();
      const signedIn = await backend.signInToLibraryFolder(
        missing?.folder.id ?? "",
      );
      return [signedIn, (await backend.missingLibraryFolders()).length];
    }),
  );

  expect(outcomes).toEqual([
    ["cancelled", 1],
    ["failed", 1],
  ]);
});

test("leaves a share missing when choosing it again is cancelled or fails", async () => {
  const outcomes = await Promise.all(
    ["cancelled", "failed"].map(async (signIn) => {
      const { backend } = backendFor(`?missing=share&signin=${signIn}`);
      const [missing] = await backend.missingLibraryFolders();
      const relocated = await backend.relocateLibraryFolder(
        missing?.folder.id ?? "",
      );
      return [
        relocated?.outcome.kind ?? null,
        (await backend.missingLibraryFolders()).length,
      ];
    }),
  );

  expect(outcomes).toEqual([
    [null, 1],
    ["unreachable", 1],
  ]);
});

test("tells a disconnected drive, lost access and each share apart", async () => {
  const problems = await Promise.all(
    ["drive", "access", "sign-in", "mount", "share"].map(async (kind) => {
      const [missing] = await backendFor(
        `?missing=${kind}`,
      ).backend.missingLibraryFolders();
      return missing?.problem.kind;
    }),
  );

  expect(problems).toEqual([
    "driveDisconnected",
    "lostAccess",
    "needsSignIn",
    "needsMounting",
    "shareUnreachable",
  ]);
});

test("holds thousands of series once asked, as the fast-scroll boards draw", async () => {
  const { backend } = backendFor("?library=thousands");

  expect(await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter)).toBe(
    12_480,
  );
});

test("lists each book read once in History, newest first, found by title", async () => {
  const { backend } = backendFor();

  const all = await backend.readingHistory(null, {
    kind: "books",
    matching: "",
  });
  const found = await backend.readingHistory(null, {
    kind: "books",
    matching: "SERIES 04",
  });

  const started = all.entries.map((entry) => entry.startedAtMs);
  expect([
    new Set(all.entries.map((entry) => entry.book)).size,
    started.toSorted((one, other) => other - one),
    found.entries.every((entry) => entry.seriesTitle === "Sample Series 04"),
    found.entries.length > 0,
  ]).toEqual([all.entries.length, started, true, true]);
});

test("gives each book read its own History row at every hour of the day", async () => {
  vi.useFakeTimers();
  try {
    const { backend } = backendFor();
    const folded: number[] = [];
    for (let hour = 0; hour < 24; hour += 1) {
      vi.setSystemTime(new Date(2026, 11, 9, hour, 30));
      const { entries } = await backend.readingHistory(null, {
        kind: "books",
        matching: "",
      });
      expect(entries.length).toBeGreaterThan(1);
      const rows = new Set(
        entries.map(({ day, series }) => `${String(day.day)}:${series}`),
      );
      if (rows.size !== entries.length) {
        folded.push(hour);
      }
    }

    expect(folded).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test("removes a book from History and puts it back on Undo", async () => {
  const { backend } = backendFor();
  const books = { kind: "books", matching: "" } as const;
  const [first] = (await backend.readingHistory(null, books)).entries;
  const book = first?.book ?? "";

  const mark = await backend.removeFromHistory(book);
  const removed = (await backend.readingHistory(null, books)).entries;
  await backend.restoreToHistory(book, mark);
  const restored = (await backend.readingHistory(null, books)).entries;

  expect([
    removed.some((entry) => entry.book === book),
    restored.some((entry) => entry.book === book),
  ]).toEqual([false, true]);
});

test("clears History and puts it back on Undo", async () => {
  const { backend } = backendFor();
  const books = { kind: "books", matching: "" } as const;
  const before = (await backend.readingHistory(null, books)).entries.length;

  const mark = await backend.clearHistory();
  const cleared = (await backend.readingHistory(null, books)).entries.length;
  await backend.restoreHistory(mark);

  expect([
    cleared,
    (await backend.readingHistory(null, books)).entries.length,
  ]).toEqual([0, before]);
});

test("lists the last book of a series read to the end as finished", async () => {
  const { backend } = backendFor();

  const { entries } = await backend.readingHistory(null, {
    kind: "books",
    matching: "",
  });

  expect(entries.some((entry) => entry.readTo.state === "end")).toBe(true);
});

test("fails to read History when the library can't be read", async () => {
  const { backend } = backendFor("?library=failed");

  await expect(
    backend.readingHistory(null, { kind: "books", matching: "" }),
  ).rejects.toThrow();
});

test("keeps edits to a series' details", async () => {
  const { backend } = backendFor();

  expect(await backend.keepsDetailEdits()).toBe(true);
});

test("gives a series' details as its files say, with nothing edited", async () => {
  const { backend } = backendFor();

  const details = await backend.seriesDetails(sampleSeriesId(4));

  expect(details).toEqual({
    title: { fromFile: "Sample Series 04", source: "folderName", edited: null },
    people: {
      fromFile: [{ name: "Author A", roles: ["writer", "penciller"] }],
      edited: null,
    },
    tags: {
      fromFile: ["Slice of life", "Seinen", "Sea", "Letters"],
      edited: null,
    },
    summary: {
      fromFile:
        "A lighthouse keeper’s apprentice spends a winter at the harbour gate, writing letters to a sister across the northern sea.",
      edited: null,
    },
    year: { fromFile: 2008, source: "files" },
    language: { fromFile: "ja", source: "fileName" },
    isMarkedAdult: false,
    isRatedAdult: false,
    hasChosenCover: false,
  });
});

test("shows the edited details over the files' everywhere the series appears", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(4);

  await backend.editSeriesDetails(series, {
    title: "The Harbour Gate",
    people: [{ name: "Author C", roles: ["penciller"] }],
    tags: ["Seinen"],
    summary: "Letters across the sea.",
    isMarkedAdult: true,
  });
  const overview = await backend.seriesOverview(series);
  const listed = (await backend.librarySeries(null, NEWEST_FIRST)).series.find(
    ({ id }) => id === series,
  );

  expect({
    title: overview.title,
    creators: overview.creators.map(({ name, roles }) => [
      name,
      shownRole(roles),
    ]),
    tags: overview.tags,
    summary: overview.summary,
    listed: [listed?.title, listed?.isAdult],
    edited: (await backend.seriesDetails(series)).title,
  }).toEqual({
    title: "The Harbour Gate",
    creators: [["Author C", "art"]],
    tags: ["Seinen"],
    summary: "Letters across the sea.",
    listed: ["The Harbour Gate", true],
    edited: {
      fromFile: "Sample Series 04",
      source: "folderName",
      edited: "The Harbour Gate",
    },
  });
});

test("goes back to the file's value for each detail left out", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(4);
  await backend.editSeriesDetails(series, {
    title: "The Harbour Gate",
    people: [],
    tags: [],
    summary: "Letters across the sea.",
    isMarkedAdult: true,
  });

  await backend.editSeriesDetails(series, {
    title: null,
    people: null,
    tags: null,
    summary: null,
    isMarkedAdult: false,
  });
  const overview = await backend.seriesOverview(series);

  expect([
    overview.title,
    overview.tags.length,
    overview.creators.length,
  ]).toEqual(["Sample Series 04", 4, 1]);
});

test("says the files rate a series 18+", async () => {
  const { backend } = backendFor();

  expect((await backend.seriesDetails(sampleSeriesId(13))).isRatedAdult).toBe(
    true,
  );
});

test("opens on the first launch when asked, until it is finished", async () => {
  const { backend } = backendFor("?launch=first");

  const before = await backend.firstLaunchFinished();
  await backend.finishFirstLaunch();
  const after = await backend.firstLaunchFinished();

  expect([before, after]).toEqual([false, true]);
});

test("starts with the first launch finished", async () => {
  const { backend } = backendFor();

  expect(await backend.firstLaunchFinished()).toBe(true);
});

test("lists the home folder the app keeps its data in before the linked one", async () => {
  const { backend } = backendFor("?platform=linux");

  const page = await backend.libraryFolders(null);

  expect(page.folders.map((folder) => [folder.kind, folder.location])).toEqual([
    ["home", "~/.local/share/app.omnileaf"],
    ["linked", "/media/Sample Comics"],
  ]);
});

test("keeps the home folder in an empty library", async () => {
  const { backend } = backendFor("?library=empty");

  const page = await backend.libraryFolders(null);

  expect(page.folders.map((folder) => folder.kind)).toEqual(["home"]);
});

test("finds no library already in the home folder", async () => {
  const { backend } = backendFor();

  expect(await backend.foundLibrary()).toBeNull();
});

test("finds its own series and books already in the home folder when asked, last backed up on 12 October", async () => {
  const { backend } = backendFor("?home=library");

  const found = await backend.foundLibrary();

  expect(found).toEqual({
    series: 21,
    books: 336,
    lastBackupAtMs: Date.UTC(2026, 9, 12, 9),
  });
});

const PICKED_HOME = "Internal storage › Folder";

test.each(["android", "linux", "ios"])(
  "cancels choosing a home folder on %s unless asked otherwise",
  async (platform) => {
    const { backend } = backendFor(`?platform=${platform}`);

    expect(await backend.chooseHomeFolder()).toBeNull();
  },
);

test("offers an empty folder for the home folder on Android when asked to", async () => {
  const { backend } = backendFor("?platform=android&homepick=empty");

  expect(await backend.chooseHomeFolder()).toEqual({
    location: PICKED_HOME,
    choice: { kind: "empty" },
  });
});

test("offers the current home folder again on Android when asked to", async () => {
  const { backend } = backendFor("?platform=android&homepick=current");

  expect(await backend.chooseHomeFolder()).toEqual({
    location: PICKED_HOME,
    choice: { kind: "current" },
  });
});

test("can't read the folder picked for the home folder on Android when asked to", async () => {
  const { backend } = backendFor("?platform=android&homepick=unreadable");

  const choosing = (async () => backend.chooseHomeFolder())();

  await expect(choosing).rejects.toMatchObject({
    error: { code: "folderUnreadable" },
  });
});

test("keeps choosing a home folder cancelled off Android, whatever is asked", async () => {
  const { backend } = backendFor("?platform=linux&homepick=empty");

  expect(await backend.chooseHomeFolder()).toBeNull();
});

test("moves the home folder on Android without restarting", async () => {
  const { backend } = backendFor("?platform=android&homepick=empty");
  await backend.chooseHomeFolder();

  const moved = await backend.moveHomeFolder();

  expect(moved.kind).toBe("moved");
});

test("lists the moved folder as the home folder at the place it was picked", async () => {
  const { backend } = backendFor("?platform=android&homepick=empty");
  await backend.chooseHomeFolder();
  const moved = await backend.moveHomeFolder();

  const { folders } = await backend.libraryFolders(null);

  expect(
    folders
      .filter((folder) => folder.kind === "home")
      .map((folder) => [folder.id, folder.location]),
  ).toEqual([[moved.kind === "moved" && moved.folder, PICKED_HOME]]);
});

test("keeps the home folder where it was until a move lands", async () => {
  const { backend } = backendFor("?platform=android&homepick=empty");
  await backend.chooseHomeFolder();

  const { folders } = await backend.libraryFolders(null);

  expect(folders.find((folder) => folder.kind === "home")?.location).toBe(
    "/data/user/0/app.omnileaf",
  );
});

test("restarts after moving the home folder on a desktop", async () => {
  const { backend } = backendFor("?platform=linux");

  expect(await backend.moveHomeFolder()).toEqual({ kind: "restarting" });
});

test("ignores an unknown home folder pick", () => {
  expect(scenarioFrom(new URLSearchParams("homepick=sideways")).homePick).toBe(
    "cancel",
  );
});

test("uses its storage as the Storage board draws it, with room to spare", async () => {
  const { backend } = backendFor();

  const used = await backend.checkStorage();

  expect(used).toMatchObject({
    omnileafBytes: 1_440_000_000,
    cachedPagesBytes: 1_200_000_000,
    coversBytes: 210_000_000,
    isLow: false,
  });
});

test("runs low with 1.1 GB free when asked to", async () => {
  const { backend } = backendFor("?space=low");

  const used = await backend.checkStorage();

  expect([used.freeBytes, used.isLow]).toEqual([1_100_000_000, true]);
});

test("frees what it clears and stops running low once there's room", async () => {
  const { backend } = backendFor("?space=low");

  await backend.clearCachedPages();
  await backend.clearCovers();
  const used = await backend.checkStorage();

  expect(used).toMatchObject({
    omnileafBytes: 30_000_000,
    cachedPagesBytes: 0,
    coversBytes: 0,
    freeBytes: 2_510_000_000,
    isLow: false,
  });
});

const VOLUME_TWO = {
  shown: "all",
  direction: "ascending",
  volume: 2,
} as const;

test("lists the chapters filed in one volume of the sample series that files chapters in volumes, and sums the volume up", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(21);

  const second = await backend.seriesBooks(series, VOLUME_TWO, null);
  const overview = await backend.seriesVolume(series, 2);
  const absent = await backend.seriesVolume(series, 3);

  expect([
    second.books.map((book) => book.title),
    overview?.bookCount,
    overview?.readCount,
    overview?.firstPosition,
    absent,
  ]).toEqual([
    [
      "Volume 2 · Chapter 5",
      "Volume 2 · Chapter 6",
      "Volume 2 · Chapter 7",
      "Volume 2 · Chapter 8",
    ],
    4,
    1,
    second.books[0]?.position,
    null,
  ]);
});

test("counts the chapters read and started in each volume of the sample series that files chapters in volumes", async () => {
  const { backend } = backendFor();

  const [filed, unfiled] = await Promise.all([
    backend.seriesChapterVolumes(sampleSeriesId(21)),
    backend.seriesChapterVolumes(sampleSeriesId(4)),
  ]);

  expect([filed, unfiled]).toEqual([
    [
      { volume: 1, bookCount: 4, readCount: 4, startedCount: 4 },
      { volume: 2, bookCount: 4, readCount: 1, startedCount: 2 },
    ],
    [],
  ]);
});

test("goes on inside each volume of the sample series that files chapters in volumes from its chapter up next, and counts its pages", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(21);

  const [first, second] = await Promise.all([
    backend.seriesVolume(series, 1),
    backend.seriesVolume(series, 2),
  ]);

  expect([
    first?.upNext,
    second?.upNext?.title,
    second?.upNext?.reading,
    second?.pageCount,
  ]).toEqual([
    null,
    "Volume 2 · Chapter 6",
    { state: "started", page: 11 },
    112,
  ]);
});

test("goes on inside a volume of the sample series from its started chapter before an earlier chapter not read", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(21);
  const { books } = await backend.seriesBooks(series, VOLUME_TWO, null);
  const chapterFive = books
    .filter((book) => book.title === "Volume 2 · Chapter 5")
    .map((book) => book.id);
  await backend.markBooks(chapterFive, "unread");

  const overview = await backend.seriesVolume(series, 2);
  const after = await backend.seriesBooks(series, VOLUME_TWO, null);

  expect([
    after.books.slice(0, 2).map((book) => [book.title, book.reading.state]),
    overview?.upNext?.title,
  ]).toEqual([
    [
      ["Volume 2 · Chapter 5", "notStarted"],
      ["Volume 2 · Chapter 6", "started"],
    ],
    "Volume 2 · Chapter 6",
  ]);
});

const STARTED_CHAPTER = sampleBookId(21, 6);

async function readingOfChapter(
  backend: ReturnType<typeof backendFor>["backend"],
) {
  const { books } = await backend.seriesBooks(
    sampleSeriesId(21),
    VOLUME_TWO,
    null,
  );
  return books.find((book) => book.id === STARTED_CHAPTER)?.reading;
}

test("puts a started chapter back on its page when its mark as read is undone", async () => {
  const { backend } = backendFor();
  const undo = await backend.markBooksUndoable([STARTED_CHAPTER], "read");
  if (undo === null) {
    throw new Error("expected an Undo receipt");
  }

  await backend.undoLibraryChange(undo);

  expect(await readingOfChapter(backend)).toEqual({
    state: "started",
    page: 11,
  });
});

test("keeps the new page and refuses Undo once reading supersedes a mark", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(21);
  const book = sampleBookId(21, 6);
  await backend.readingRestored(book, 10, 0, "opened");
  const undo = await backend.markBooksUndoable([book], "read");
  if (undo === null) {
    throw new Error("expected an Undo receipt");
  }
  await backend.pageShown(book, 13, 0);
  await backend.closeBook(book, 0);

  const reopened = await backend.openBook(book, []);
  expect(reopened.startPage).toBe(13);
  expect(reopened.reading).toEqual({ state: "started", page: 14 });
  expect(await backend.undoLibraryChange(undo)).toBe("unavailable");

  const { books } = await backend.seriesBooks(series, VOLUME_TWO, null);
  expect(books.find((one) => one.id === book)?.reading).toEqual({
    state: "started",
    page: 14,
  });
  expect((await backend.openBook(book, [])).startPage).toBe(13);
});

test("does not replace the receipt from the first mark when the book is already marked read", async () => {
  const { backend } = backendFor();
  const book = sampleBookId(21, 6);
  const undo = await backend.markBooksUndoable([book], "read");

  expect(await backend.markBooksUndoable([book], "read")).toBeNull();

  if (undo === null) {
    throw new Error("expected an Undo receipt");
  }
  expect(await backend.undoLibraryChange(undo)).toBe("restored");
});

test("takes a started chapter off its page when it is marked unread, and puts it back on Undo", async () => {
  const { backend } = backendFor();

  const undo = await backend.markBooksUndoable([STARTED_CHAPTER], "unread");
  const unread = await readingOfChapter(backend);
  const opened = await backend.openBook(STARTED_CHAPTER, []);
  const again = await backend.markBooksUndoable([STARTED_CHAPTER], "unread");
  if (undo === null) {
    throw new Error("expected an Undo receipt");
  }
  const undone = await backend.undoLibraryChange(undo);

  expect([unread, opened.startPage, again, undone]).toEqual([
    { state: "notStarted" },
    0,
    null,
    "restored",
  ]);
  expect(await readingOfChapter(backend)).toEqual({
    state: "started",
    page: 11,
  });
});

test("refuses to undo a mark as unread once the chapter is read again", async () => {
  const { backend } = backendFor();
  const undo = await backend.markBooksUndoable([STARTED_CHAPTER], "unread");
  if (undo === null) {
    throw new Error("expected an Undo receipt");
  }
  await backend.readingRestored(STARTED_CHAPTER, 0, 0, "opened");
  await backend.pageShown(STARTED_CHAPTER, 1, 0);

  expect(await backend.undoLibraryChange(undo)).toBe("unavailable");
  expect(await readingOfChapter(backend)).toEqual({
    state: "started",
    page: 2,
  });
});

type SampleBackend = ReturnType<typeof backendFor>["backend"];

async function threeChapters(backend: SampleBackend) {
  const { books } = await backend.seriesBooks(
    sampleSeriesId(21),
    VOLUME_TWO,
    null,
  );
  return books.slice(0, 3).map((book) => book.id);
}

async function readingsOf(backend: SampleBackend, ids: readonly string[]) {
  const { books } = await backend.seriesBooks(
    sampleSeriesId(21),
    VOLUME_TWO,
    null,
  );
  return ids.map((id) => books.find((book) => book.id === id)?.reading);
}

async function readTo(backend: SampleBackend, book: string, page: number) {
  await backend.readingRestored(book, 0, 0, "opened");
  await backend.pageShown(book, page, 0);
  await backend.closeBook(book, 0);
}

async function markWithReceipt(
  backend: SampleBackend,
  books: string[],
  mark: "read" | "unread",
) {
  const undo = await backend.markBooksUndoable(books, mark);
  if (undo === null) {
    throw new Error("expected an Undo receipt");
  }
  return undo;
}

const STARTED_ON_PAGE_THREE = { state: "started", page: 3 };

test.each([
  { mark: "unread", before: { state: "read" } },
  { mark: "read", before: { state: "started", page: 6 } },
] as const)(
  "undo of marking three chapters $mark puts back those not read since, and is refused once all were",
  async ({ mark, before }) => {
    const outcomes = [];
    for (const readSince of [1, 3]) {
      const { backend } = backendFor();
      const chapters = await threeChapters(backend);
      await backend.markBooks(chapters, "read");
      if (before.state === "started") {
        for (const chapter of chapters) {
          await readTo(backend, chapter, before.page - 1);
        }
      }
      const undo = await markWithReceipt(backend, chapters, mark);
      for (const chapter of chapters.slice(0, readSince)) {
        await readTo(backend, chapter, 2);
      }

      const undone = await backend.undoLibraryChange(undo);

      outcomes.push([undone, await readingsOf(backend, chapters)]);
    }

    expect(outcomes).toEqual([
      ["restored", [STARTED_ON_PAGE_THREE, before, before]],
      [
        "unavailable",
        [STARTED_ON_PAGE_THREE, STARTED_ON_PAGE_THREE, STARTED_ON_PAGE_THREE],
      ],
    ]);
  },
);

test("a newer mark takes only its own chapters out of an older Undo", async () => {
  const { backend } = backendFor();
  const chapters = (await threeChapters(backend)).slice(0, 2);
  const [readOn] = chapters;
  if (readOn === undefined) {
    throw new Error("expected chapters in the volume");
  }
  await backend.markBooks(chapters, "read");
  const older = await markWithReceipt(backend, chapters, "unread");
  await readTo(backend, readOn, 2);
  const newer = await markWithReceipt(backend, [readOn], "unread");

  const undoneOlder = await backend.undoLibraryChange(older);
  const afterOlder = await readingsOf(backend, chapters);
  const undoneNewer = await backend.undoLibraryChange(newer);
  const afterNewer = await readingsOf(backend, chapters);

  expect([undoneOlder, afterOlder]).toEqual([
    "restored",
    [{ state: "notStarted" }, { state: "read" }],
  ]);
  expect([undoneNewer, afterNewer]).toEqual([
    "restored",
    [STARTED_ON_PAGE_THREE, { state: "read" }],
  ]);
});

test("undo puts a chapter back though one never opened was read since, and is refused when only that one is left", async () => {
  const outcomes = [];
  for (const readsNeverOpened of [true, false]) {
    const { backend } = backendFor();
    const [started, neverOpened] = await threeChapters(backend);
    if (started === undefined || neverOpened === undefined) {
      throw new Error("expected chapters in the volume");
    }
    await backend.markBooks([started], "read");
    await backend.markBooks([neverOpened], "unread");
    const undo = await markWithReceipt(
      backend,
      [started, neverOpened],
      "unread",
    );
    await readTo(backend, readsNeverOpened ? neverOpened : started, 2);

    const undone = await backend.undoLibraryChange(undo);

    outcomes.push([undone, await readingsOf(backend, [started, neverOpened])]);
  }

  expect(outcomes).toEqual([
    ["restored", [{ state: "read" }, STARTED_ON_PAGE_THREE]],
    ["unavailable", [STARTED_ON_PAGE_THREE, { state: "notStarted" }]],
  ]);
});

const SHOWING_EVERY_BOOK = {
  shown: "all",
  direction: "ascending",
} as const;

const LIBRARY_FOLDER = "folder";

test("drops a removed series and its books from the library", async () => {
  const { backend } = backendFor();
  const before = await backend.libraryFolderBookCount(LIBRARY_FOLDER);

  const report = await backend.removeFromLibrary(
    [{ kind: "series", id: sampleSeriesId(8) }],
    false,
  );

  const titles = (await backend.librarySeries(null, NEWEST_FIRST)).series.map(
    (series) => series.title,
  );
  expect([
    report.removedSeries,
    report.removedBooks,
    titles.includes("Sample Series 08"),
    await backend.libraryFolderBookCount(LIBRARY_FOLDER),
    await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter),
  ]).toEqual([1, 4, false, before - 4, 20]);
});

test("removes a single book and leaves the other books under their own ids", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(8);

  const report = await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(8, 2) }],
    false,
  );

  const { books } = await backend.seriesBooks(series, SHOWING_EVERY_BOOK, null);
  expect([report.removedSeries, report.removedBooks]).toEqual([0, 1]);
  expect(books.map((book) => book.id)).toEqual([
    sampleBookId(8, 1),
    sampleBookId(8, 3),
    sampleBookId(8, 4),
  ]);
});

test("counts a series and one of its books once, and an unknown target not at all", async () => {
  const { backend } = backendFor();

  const report = await backend.removeFromLibrary(
    [
      { kind: "series", id: sampleSeriesId(10) },
      { kind: "book", id: sampleBookId(10, 1) },
      { kind: "series", id: sampleSeriesId(999) },
      { kind: "book", id: sampleBookId(999, 1) },
    ],
    false,
  );

  expect([report.removedSeries, report.removedBooks]).toEqual([1, 2]);
});

test("previews a series as its books, one file each, in the sample folder", async () => {
  const { backend } = backendFor();

  const preview = await backend.previewRemoval([
    { kind: "series", id: sampleSeriesId(8) },
  ]);

  expect(preview).toEqual({ books: 4, files: 4, folders: 1 });
});

test("previews a single book as one file in one folder", async () => {
  const { backend } = backendFor();

  const preview = await backend.previewRemoval([
    { kind: "book", id: sampleBookId(8, 2) },
  ]);

  expect(preview).toEqual({ books: 1, files: 1, folders: 1 });
});

test("previews a series and one of its books once, and an unknown target not at all", async () => {
  const { backend } = backendFor();

  const preview = await backend.previewRemoval([
    { kind: "series", id: sampleSeriesId(10) },
    { kind: "book", id: sampleBookId(10, 1) },
    { kind: "series", id: sampleSeriesId(999) },
    { kind: "book", id: sampleBookId(999, 1) },
  ]);

  expect(preview).toEqual({ books: 2, files: 2, folders: 1 });
});

test("previews no folders when no target is held", async () => {
  const { backend } = backendFor();

  const preview = await backend.previewRemoval([
    { kind: "series", id: sampleSeriesId(999) },
  ]);

  expect(preview).toEqual({ books: 0, files: 0, folders: 0 });
});

test("previews the same answer when asked again", async () => {
  const { backend } = backendFor();
  const targets: RemovalTarget[] = [{ kind: "series", id: sampleSeriesId(8) }];
  const first = await backend.previewRemoval(targets);

  const again = await backend.previewRemoval(targets);

  expect(again).toEqual(first);
});

test("previews what deleting the same targets then reports as files", async () => {
  const { backend } = backendFor();
  const targets: RemovalTarget[] = [
    { kind: "series", id: sampleSeriesId(8) },
    { kind: "book", id: sampleBookId(8, 1) },
    { kind: "book", id: sampleBookId(1, 3) },
  ];
  const preview = await backend.previewRemoval(targets);

  const report = await backend.removeFromLibrary(targets, true);

  expect([preview.books, preview.files]).toEqual([
    report.removedBooks,
    report.files.length,
  ]);
});

test("previews nothing for books already removed", async () => {
  const { backend } = backendFor();
  const targets: RemovalTarget[] = [{ kind: "series", id: sampleSeriesId(8) }];
  await backend.removeFromLibrary(targets, false);

  const preview = await backend.previewRemoval(targets);

  expect(preview).toEqual({ books: 0, files: 0, folders: 0 });
});

test("previews a series again after its folder is added back", async () => {
  const { backend } = backendFor();
  const targets: RemovalTarget[] = [{ kind: "series", id: sampleSeriesId(8) }];
  await backend.removeFromLibrary(targets, false);
  await backend.addLibraryFolder("never", null);

  const preview = await backend.previewRemoval(targets);

  expect(preview).toEqual({ books: 4, files: 4, folders: 1 });
});

test("changes nothing in the library and wakes nothing when it previews", async () => {
  const { backend, emitted } = backendFor();
  const before = await backend.libraryFolderBookCount(LIBRARY_FOLDER);

  await backend.previewRemoval([{ kind: "series", id: sampleSeriesId(8) }]);

  expect(await backend.libraryFolderBookCount(LIBRARY_FOLDER)).toBe(before);
  expect(emitted).toEqual([]);
});

function volumesOf(series: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    sampleBookId(series, index + 1),
  );
}

async function outcomesOfDeleting(search: string, series: number) {
  const { backend } = backendFor(search);
  const report = await backend.removeFromLibrary(
    [{ kind: "series", id: sampleSeriesId(series) }],
    true,
  );
  return report.files.map(({ book, outcome }) => [book, outcome]);
}

test("trashes every file of a removed series by default", async () => {
  const outcomes = await outcomesOfDeleting("", 8);

  expect(outcomes).toEqual(
    volumesOf(8, 4).map((book) => [book, { kind: "trashed" }]),
  );
});

test("names each file after its book and type", async () => {
  const { backend } = backendFor();

  const report = await backend.removeFromLibrary(
    [{ kind: "series", id: sampleSeriesId(8) }],
    true,
  );

  expect(report.files.map(({ name }) => name)).toEqual([
    "Volume 1.cbz",
    "Volume 2.cbz",
    "Volume 3.cbz",
    "Volume 4.cbz",
  ]);
});

test.each(["ios", "android"])(
  "deletes the files outright on %s, which has no trash",
  async (platform) => {
    const outcomes = await outcomesOfDeleting(`platform=${platform}`, 8);

    expect(outcomes).toEqual(
      volumesOf(8, 4).map((book) => [book, { kind: "deleted" }]),
    );
  },
);

test("reports a missing file as missing and trashes the rest", async () => {
  const outcomes = await outcomesOfDeleting("", 4);

  expect(outcomes.map(([, outcome]) => outcome)).toEqual([
    { kind: "trashed" },
    { kind: "trashed" },
    { kind: "trashed" },
    { kind: "trashed" },
    { kind: "trashed" },
    { kind: "missing" },
    { kind: "trashed" },
    { kind: "trashed" },
  ]);
});

test("reports every kind of outcome when the removal is mixed", async () => {
  const outcomes = await outcomesOfDeleting("removal=mixed", 8);

  expect(outcomes).toEqual([
    [sampleBookId(8, 1), { kind: "trashed" }],
    [sampleBookId(8, 2), { kind: "deleted" }],
    [sampleBookId(8, 3), { kind: "missing" }],
    [sampleBookId(8, 4), { kind: "failed", reason: "permissionDenied" }],
  ]);
});

test("fails each file for a different reason when the removal is failed", async () => {
  const outcomes = await outcomesOfDeleting("removal=failed", 8);

  expect(outcomes).toEqual([
    [sampleBookId(8, 1), { kind: "failed", reason: "permissionDenied" }],
    [sampleBookId(8, 2), { kind: "failed", reason: "locked" }],
    [sampleBookId(8, 3), { kind: "failed", reason: "unsupportedLocation" }],
    [sampleBookId(8, 4), { kind: "failed", reason: "other" }],
  ]);
});

test("ignores an unknown removal scenario", () => {
  expect(scenarioFrom(new URLSearchParams("removal=sideways")).removal).toBe(
    "clean",
  );
});

test("returns no files when it keeps the files", async () => {
  const { backend } = backendFor();

  const report = await backend.removeFromLibrary(
    [{ kind: "series", id: sampleSeriesId(8) }],
    false,
  );

  expect(report.files).toEqual([]);
});

test("leaves removed books removed after a rescan", async () => {
  const { backend } = backendFor();
  await backend.removeFromLibrary(
    [
      { kind: "series", id: sampleSeriesId(8) },
      { kind: "book", id: sampleBookId(1, 1) },
    ],
    false,
  );

  await backend.rescanLibraryFolder(LIBRARY_FOLDER, "never");

  const { books } = await backend.seriesBooks(
    sampleSeriesId(1),
    SHOWING_EVERY_BOOK,
    null,
  );
  expect(books).toHaveLength(11);
  expect(await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter)).toBe(20);
});

test("brings removed books back with their reading when the folder is added again", async () => {
  const { backend } = backendFor();
  await backend.markBooks([sampleBookId(8, 2)], "read");
  await backend.removeFromLibrary(
    [
      { kind: "series", id: sampleSeriesId(8) },
      { kind: "book", id: sampleBookId(1, 3) },
    ],
    false,
  );

  await backend.addLibraryFolder("untilForgotten", null);
  const scan = finishedAddOf(await backend.libraryFolderScans());

  const eight = await backend.seriesBooks(
    sampleSeriesId(8),
    SHOWING_EVERY_BOOK,
    null,
  );
  const one = await backend.seriesBooks(
    sampleSeriesId(1),
    SHOWING_EVERY_BOOK,
    null,
  );
  expect(scan).toMatchObject({ series: 1, books: 5 });
  expect(eight.books.map((book) => book.id)).toEqual([
    sampleBookId(8, 1),
    sampleBookId(8, 2),
    sampleBookId(8, 3),
    sampleBookId(8, 4),
  ]);
  expect(eight.books[1]?.reading).toEqual({ state: "read" });
  expect(one.books.map((book) => book.position)).toEqual(
    Array.from({ length: 12 }, (_, index) => index + 1),
  );
  expect(await backend.librarySeriesCount(NEW_LIBRARY_LISTING.filter)).toBe(21);
});

test("wakes library and folder count changes when it removes a book", async () => {
  const { backend, emitted } = backendFor();

  await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(8, 1) }],
    false,
  );

  expect(emitted).toEqual([
    "library-changed",
    "folder-count-visibility-changed",
  ]);
});

test("keeps the art of the books after a removed one where it was", async () => {
  const { backend } = backendFor();
  const series = sampleSeriesId(8);
  const before = await backend.seriesBooks(series, SHOWING_EVERY_BOOK, null);
  const coverOf = (books: typeof before.books, id: string) =>
    books.find((book) => book.id === id)?.cover;
  const pathsOf = async (id: string) =>
    (await backend.openBook(id, [])).pages.map(({ path }) => path);
  const thirdPagesBefore = await pathsOf(sampleBookId(8, 3));

  await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(8, 2) }],
    false,
  );

  const after = await backend.seriesBooks(series, SHOWING_EVERY_BOOK, null);
  expect(after.books.map((book) => book.position)).toEqual([1, 2, 3]);
  expect(coverOf(after.books, sampleBookId(8, 3))).toBe(
    coverOf(before.books, sampleBookId(8, 3)),
  );
  expect(coverOf(after.books, sampleBookId(8, 4))).toBe(
    coverOf(before.books, sampleBookId(8, 4)),
  );
  expect(await pathsOf(sampleBookId(8, 3))).toEqual(thirdPagesBefore);
});

test.each([
  {
    reading: "finished",
    series: 8,
    matching: "Sample Series 08",
    read: [sampleBookId(8, 3)],
  },
  { reading: "started", series: 4, matching: "Sample Series 04", read: [] },
])(
  "keeps the cover of a $reading book in History after a removed one before it",
  async ({ series, matching, read }) => {
    const { backend } = backendFor();
    const books = { kind: "books", matching } as const;
    await backend.markBooks(read, "read");
    const coversOf = async () =>
      (await backend.readingHistory(null, books)).entries.map(
        ({ book, cover }) => [book, cover],
      );
    const before = await coversOf();

    await backend.removeFromLibrary(
      [{ kind: "book", id: sampleBookId(series, 2) }],
      false,
    );

    expect(before).not.toEqual([]);
    expect(await coversOf()).toEqual(before);
  },
);

test("keeps the reading and bookmarks of the books after a removed one", async () => {
  const { backend } = backendFor();
  const third = sampleBookId(8, 3);
  await backend.markBooks([third], "read");
  await backend.bookmarkPages(third, [4], true);

  await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(8, 2) }],
    false,
  );

  const { books } = await backend.seriesBooks(
    sampleSeriesId(8),
    SHOWING_EVERY_BOOK,
    null,
  );
  const bookmarked = await backend.librarySeries(
    null,
    filtered({ bookmarked: "only" }),
  );
  expect(books.find((book) => book.id === third)?.reading).toEqual({
    state: "read",
  });
  expect((await backend.openBook(third, [])).bookmarkedPages).toEqual([4]);
  expect(bookmarked.series.map(({ title }) => title)).toEqual([
    "Sample Series 04",
    "Sample Series 08",
    "Sample Series 11",
  ]);
});

test("drops the bookmark of a removed book from the series", async () => {
  const { backend } = backendFor();
  await backend.bookmarkPages(sampleBookId(8, 2), [4], true);

  await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(8, 2) }],
    false,
  );

  const bookmarked = await backend.librarySeries(
    null,
    filtered({ bookmarked: "only" }),
  );
  expect(bookmarked.series.map(({ title }) => title)).toEqual([
    "Sample Series 04",
    "Sample Series 11",
  ]);
});

test("wakes library changes when a removal is undone by adding the folder", async () => {
  const { backend, emitted } = backendFor();
  await backend.removeFromLibrary(
    [{ kind: "book", id: sampleBookId(8, 1) }],
    false,
  );
  emitted.length = 0;

  await backend.addLibraryFolder("never", null);

  expect(emitted.filter((event) => event === "library-changed")).toEqual([
    "library-changed",
  ]);
});

type ChapterHit = Awaited<
  ReturnType<FakeBackend["librarySearchChapters"]>
>["hits"][number];

const EVERY_SERIES: LibraryFilter = NEW_LIBRARY_LISTING.filter;

function chapterSearch(text: string, filter: Partial<LibraryFilter> = {}) {
  return { text, filter: { ...EVERY_SERIES, ...filter } };
}

async function everyChapterHit(
  backend: FakeBackend,
  text: string,
  filter: Partial<LibraryFilter> = {},
) {
  const hits: ChapterHit[] = [];
  let next: Parameters<FakeBackend["librarySearchChapters"]>[1] = null;
  do {
    const page = await backend.librarySearchChapters(
      chapterSearch(text, filter),
      next,
    );
    hits.push(...page.hits);
    next = page.next;
  } while (next !== null);
  return hits;
}

const seriesTitlesOf = (hits: readonly ChapterHit[]) => [
  ...new Set(hits.map((hit) => hit.seriesTitle)),
];

test("finds no chapter for blank text, answering an empty page of none", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySearchChapters(chapterSearch("   "), null);

  expect(page).toEqual({ hits: [], next: null, count: 0 });
});

test("finds no chapter for fewer than three characters, answering an empty page of none", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySearchChapters(chapterSearch(" ch "), null);

  expect(page).toEqual({ hits: [], next: null, count: 0 });
});

test("finds a chapter by its file name, naming its series, book and position with its series' cover", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySearchChapters(
    chapterSearch("harbour gate"),
    null,
  );

  expect(page).toEqual({
    hits: [
      {
        series: sampleSeriesId(19),
        seriesNumber: 19,
        seriesTitle: LONG_TITLE,
        book: sampleBookId(19, 1),
        position: 1,
        title: "Volume 1 · Arrival at the Harbour Gate",
        matchedIn: "fileName",
        volume: null,
        file: { kind: "present" },
        cover: "covers/19-4",
        isAdult: false,
      },
      {
        series: sampleSeriesId(11),
        seriesNumber: 11,
        seriesTitle: "Sample Series 11",
        book: sampleBookId(11, 148),
        position: 148,
        title: "Chapter 148 · The Harbour Gate at Night",
        matchedIn: "fileName",
        volume: null,
        file: { kind: "present" },
        cover: "covers/11-1",
        isAdult: false,
      },
    ],
    next: null,
    count: 2,
  });
});

test("tells a chapter found by its own title from those found by file name", async () => {
  const { backend } = backendFor();

  const byFileName = await everyChapterHit(backend, "chapter");
  const byOwnTitle = await everyChapterHit(backend, "breakwater station");

  expect(new Set(byFileName.map((hit) => hit.matchedIn))).toEqual(
    new Set(["fileName"]),
  );
  expect(
    byOwnTitle.map(({ title, book, matchedIn }) => [title, book, matchedIn]),
  ).toEqual([[OWN_TITLE, sampleBookId(8, 2), "comicInfo"]]);
});

test("finds a series by the title of a chapter its file names, and says which", async () => {
  const { backend } = backendFor();
  const search = chapterSearch("breakwater station");

  const found = await backend.librarySearch(null, search, "reasons");

  expect(
    found.series.map(({ series, matched }) => [series.id, matched]),
  ).toEqual([
    [sampleSeriesId(8), [{ field: "chapterTitle", title: OWN_TITLE }]],
  ]);
  expect(await backend.librarySearchCount(search)).toBe(1);
});

test("finds a series by a chapter's title typed after a number, and by no little word alone", async () => {
  const { backend } = backendFor();
  const seriesFor = async (text: string) => {
    const page = await backend.librarySearch(
      null,
      chapterSearch(text),
      "reasons",
    );
    return page.series.map(({ series }) => series.id);
  };

  expect(await seriesFor(`Chapter 12: ${OWN_TITLE}`)).toEqual([
    sampleSeriesId(8),
  ]);
  expect(await seriesFor("last")).toEqual([sampleSeriesId(8)]);
  expect(await seriesFor("chapter 12: to the")).toEqual([]);
});

test("leaves a series only its chapter's title names out of a list of titles alone", async () => {
  const { backend } = backendFor();
  const titlesFor = async (text: string) => {
    const page = await backend.librarySearch(
      null,
      chapterSearch(text),
      "titlesOnly",
    );
    return page.series.map(({ series }) => series.id);
  };

  expect(await titlesFor("breakwater station")).toEqual([]);
  expect(await titlesFor("series 08")).toEqual([sampleSeriesId(8)]);
  expect(await titlesFor("")).toContain(sampleSeriesId(8));
});

async function chapterFileStatesOfSeries(backend: FakeBackend, number: number) {
  const hits = await everyChapterHit(backend, "volume");
  return new Set(
    hits
      .filter((hit) => hit.series === sampleSeriesId(number))
      .map((hit) => hit.file.kind),
  );
}

test("tells the chapters found in a series of a missing folder apart from those of a connected series", async () => {
  const { backend } = backendFor("?missing=folder");
  const [missing] = await backend.missingLibraryFolders();

  await backend.showMissingLibraryFolder(missing?.folder.id ?? "", true);

  expect([
    await chapterFileStatesOfSeries(backend, 3),
    await chapterFileStatesOfSeries(backend, 4),
  ]).toEqual([new Set(["notConnected"]), new Set(["present", "missing"])]);
});

test("finds a chapter whatever the letter case and order of the words typed", async () => {
  const { backend } = backendFor();

  const hits = await everyChapterHit(backend, "GATE  Harbour");

  expect(hits.map((hit) => hit.book)).toEqual([
    sampleBookId(19, 1),
    sampleBookId(11, 148),
  ]);
});

test("finds no chapter while every series holds no books", async () => {
  const { backend } = backendFor("series=empty");

  const page = await backend.librarySearchChapters(
    chapterSearch("volume"),
    null,
  );

  expect(page).toEqual({ hits: [], next: null, count: 0 });
});

test("finds no chapter in the series of a missing folder", async () => {
  const { backend } = backendFor("missing=folder");
  const missing = new Set([3, 6, 9, 12, 15, 18].map(sampleSeriesId));

  const hits = await everyChapterHit(backend, "volume 2");

  expect(hits.length).toBeGreaterThan(0);
  expect(hits.filter((hit) => missing.has(hit.series))).toEqual([]);
});

test("pages through the hits twenty at a time with a cursor, each hit once and the count the same on every page", async () => {
  const { backend } = backendFor();
  const pages = [];

  let next: Parameters<FakeBackend["librarySearchChapters"]>[1] = null;
  do {
    const page = await backend.librarySearchChapters(
      chapterSearch("chapter"),
      next,
    );
    pages.push(page);
    next = page.next;
  } while (next !== null);

  const books = pages.flatMap((page) => page.hits.map((hit) => hit.book));
  const sizes = pages.map((page) => page.hits.length);
  expect([
    pages.length > 1,
    sizes.slice(0, -1).every((size) => size === 20),
    new Set(books).size === books.length,
    new Set(pages.map((page) => page.count)),
  ]).toEqual([true, true, true, new Set([books.length])]);
});

test("counts the hits as a number, the sample never exhausting the window of candidates the library examines", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySearchChapters(
    chapterSearch("chapter"),
    null,
  );

  expect(page.count).toBe((await everyChapterHit(backend, "chapter")).length);
});

test("finds no chapter for the Book format, as the library holds none of that format yet", async () => {
  const { backend } = backendFor();

  const page = await backend.librarySearchChapters(
    chapterSearch("harbour gate", { formats: ["book"] }),
    null,
  );

  expect(page).toEqual({ hits: [], next: null, count: 0 });
});

test("narrows the hits to the manga series for Manga and to the other series for Comic, whatever Book is chosen beside them", async () => {
  const { backend } = backendFor();
  const found = async (formats: LibraryFilter["formats"]) =>
    seriesTitlesOf(await everyChapterHit(backend, "harbour gate", { formats }));

  expect([
    await found(["manga"]),
    await found(["manga", "book"]),
    await found(["comic"]),
    await found(["comic", "book"]),
    await found(["comic", "manga"]),
  ]).toEqual([
    ["Sample Series 11"],
    ["Sample Series 11"],
    [LONG_TITLE],
    [LONG_TITLE],
    [LONG_TITLE, "Sample Series 11"],
  ]);
});

test("narrows the hits to the series with every book read when asked for finished ones", async () => {
  const { backend } = backendFor();

  const hits = await everyChapterHit(backend, "volume 2", {
    finished: "only",
  });

  expect(seriesTitlesOf(hits)).toEqual([
    "Sample Series 02",
    "Sample Series 09",
    "Sample Series 15",
    "Sample Series 17",
  ]);
});

test("narrows the hits to the series carrying one of the tags chosen", async () => {
  const { backend } = backendFor();

  const hits = await everyChapterHit(backend, "volume 3", { tags: ["Sea"] });

  expect(seriesTitlesOf(hits)).toEqual(["Sample Series 04", LONG_TITLE]);
});

test("narrows the hits to the series with a bookmarked page when Bookmarked is the only one", async () => {
  const { backend } = backendFor();
  await backend.bookmarkPages(sampleBookId(6, 2), [3], true);

  const hits = await everyChapterHit(backend, "volume 2", {
    bookmarked: "only",
  });

  expect(hits.map((hit) => hit.book)).toEqual([
    sampleBookId(4, 2),
    sampleBookId(6, 2),
  ]);
});

test("narrows the hits to the series that are quick reads", async () => {
  const { backend } = backendFor();

  const hits = await everyChapterHit(backend, "volume 1", {
    smart: ["quickReads"],
  });

  expect(seriesTitlesOf(hits)).toEqual(["Sample Series 21"]);
});

test("leaves the adult series out of the hits once they are hidden", async () => {
  const { backend } = backendFor();
  const shown = await everyChapterHit(backend, "volume 2");
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: true,
  });

  const hidden = await everyChapterHit(backend, "volume 2");

  expect([
    seriesTitlesOf(shown).includes("Sample Series 17"),
    seriesTitlesOf(hidden).includes("Sample Series 17"),
  ]).toEqual([true, false]);
});

test.each(HIDING_WAYS)(
  "leaves the hidden series out of the hits, the count and the cursor while $way",
  async ({ hide }) => {
    const { backend } = backendFor();
    const adult = new Set([13, 17].map(sampleSeriesId));
    const search = chapterSearch("volume", {
      unread: "only",
      formats: ["manga"],
    });
    const everyone = await backend.librarySearchChapters(search, null);
    await hide(backend);

    const first = await backend.librarySearchChapters(search, null);
    const second = await backend.librarySearchChapters(search, first.next);

    expect([
      everyone.count,
      [...first.hits, ...second.hits].filter((hit) => adult.has(hit.series)),
      [first.count, second.count],
      [first.hits.length, second.hits.length],
      second.next,
    ]).toEqual([47, [], [40, 40], [20, 20], null]);
  },
);

test("suggests the words of a series title before those of a chapter title nearer the search", async () => {
  const { backend } = backendFor();

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("lettr"),
      "seriesAndChapters",
    ),
  ).toEqual({
    text: "letters",
    chapterOf: null,
  });
});

test("suggests the words of a chapter title without naming its series while screenshot mode is on", async () => {
  const { backend } = backendFor();
  await backend.setScreenshotMode(true);

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("harbor gat"),
      "seriesAndChapters",
    ),
  ).toEqual({
    text: "harbour gate",
    chapterOf: null,
  });
});

test("suggests no chapter title for a series whose books are none", async () => {
  const { backend } = backendFor("series=empty");

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("harbor gat"),
      "seriesAndChapters",
    ),
  ).toBeNull();
});

const MARKED_ADULT = {
  title: null,
  people: null,
  tags: null,
  summary: null,
  isMarkedAdult: true,
} as const;

async function markHarbourSeriesAdult(backend: FakeBackend) {
  for (const series of [11, 19]) {
    await backend.editSeriesDetails(sampleSeriesId(series), MARKED_ADULT);
  }
}

test("suggests no chapter title of an adult series the library hides", async () => {
  const { backend } = backendFor();
  await markHarbourSeriesAdult(backend);
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: true,
  });

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("harbor gat"),
      "seriesAndChapters",
    ),
  ).toBeNull();
});

test("suggests a chapter title of an adult series the library shows", async () => {
  const { backend } = backendFor();
  await markHarbourSeriesAdult(backend);

  expect(
    await backend.librarySpellingSuggestion(
      chapterSearch("harbor gat"),
      "seriesAndChapters",
    ),
  ).toEqual({
    text: "harbour gate",
    chapterOf: LONG_TITLE,
  });
});

test("suggests no chapter title of an adult series while screenshot mode is on, and one once it is off", async () => {
  const { backend } = backendFor();
  await backend.editSeriesDetails(sampleSeriesId(19), MARKED_ADULT);
  const shown = await backend.librarySpellingSuggestion(
    chapterSearch("arrivl at"),
    "seriesAndChapters",
  );
  await backend.setScreenshotMode(true);

  const hidden = await backend.librarySpellingSuggestion(
    chapterSearch("arrivl at"),
    "seriesAndChapters",
  );

  expect([shown, hidden]).toEqual([
    { text: "arrival at", chapterOf: LONG_TITLE },
    null,
  ]);
});

const LIGHTHOUSE_SERIES = "the lighthouse";
const MANGA_FORMAT = { formats: ["manga"] } satisfies Partial<LibraryFilter>;

async function searchedSeries(
  backend: FakeBackend,
  text: string,
  formats: LibraryFilter["formats"],
) {
  const search = { text, filter: { ...EVERY_SERIES, formats } };
  const page = await listedBy(backend, search);
  return {
    titles: page.series.map((series) => series.title).toSorted(),
    count: await backend.librarySearchCount(search),
  };
}

test("finds no series by text for the Book format, as the library holds none of that format yet", async () => {
  const { backend } = backendFor();

  expect(await searchedSeries(backend, LIGHTHOUSE_SERIES, ["book"])).toEqual({
    titles: [],
    count: 0,
  });
});

test("finds a series by text for the Comic format when it holds no manga", async () => {
  const { backend } = backendFor();

  expect(await searchedSeries(backend, LIGHTHOUSE_SERIES, ["comic"])).toEqual({
    titles: [LONG_TITLE],
    count: 1,
  });
});

test("finds only the series holding manga by text for the Manga format, whatever Book is chosen beside it", async () => {
  const { backend } = backendFor();
  const manga = (await titlesFor(MANGA_FORMAT)).toSorted();

  expect([
    await searchedSeries(backend, "sample series", ["manga"]),
    await searchedSeries(backend, "sample series", ["manga", "book"]),
    await searchedSeries(backend, LIGHTHOUSE_SERIES, ["manga"]),
  ]).toEqual([
    { titles: manga, count: manga.length },
    { titles: manga, count: manga.length },
    { titles: [], count: 0 },
  ]);
});

test("keeps the sample library's covers flat on android and stacks them elsewhere, as a new library does", async () => {
  const platforms = ["android", "ios", "macos", "windows", "linux"] as const;

  const stacked = await Promise.all(
    platforms.map(async (platform) => {
      const { backend } = backendFor(`platform=${platform}`);
      return (await backend.libraryView()).stacksSeriesCovers;
    }),
  );

  expect(stacked).toEqual([false, true, true, true, true]);
});

test("counts the volumes of each sample series as its series page does, and its chapters by how its books are numbered", async () => {
  const { backend } = backendFor();

  const { series } = await backend.librarySeries(null, NEW_LIBRARY_LISTING);

  const onSeriesPage = await Promise.all(
    series.map(async (one) => {
      const overview = await backend.seriesOverview(one.id);
      return {
        volumes: overview.volumesRead?.volumes ?? 0,
        chapters:
          overview.sections.find(({ section }) => section === "chapters")
            ?.bookCount ?? 0,
      };
    }),
  );
  expect(series.map((one) => one.volumeCount)).toEqual(
    onSeriesPage.map(({ volumes }) => volumes),
  );
  expect(series.map((one) => one.chapterCount)).toEqual(
    onSeriesPage.map(({ chapters }) => chapters),
  );
  expect(series.every((one) => one.chapterCount <= one.bookCount)).toBe(true);
  expect(series.some((one) => one.volumeCount > 0)).toBe(true);
  expect(series.some((one) => one.chapterCount > 0)).toBe(true);
});

test("draws one folder counting and one waiting its turn, keeping the waiting one until Remove cancels it", async () => {
  const { backend } = backendFor("?folders=importing");
  const importing = (states: ScanStates) =>
    states.flatMap(({ scan, task }) =>
      task.kind === "importing"
        ? [{ scan, name: task.beingAdded.name, step: task.step.kind }]
        : [],
    );
  const before = importing(await backend.libraryFolderScans());
  const waiting = before.find(({ step }) => step === "queued");
  await backend.forgetFolderScans(before.map(({ scan }) => scan));
  await backend.cancelLibraryFolderImport(
    waiting?.scan as Parameters<FakeBackend["cancelLibraryFolderImport"]>[0],
  );

  expect(before.map(({ name, step }) => [name, step])).toEqual([
    ["Sample Weekly", "running"],
    ["Sample Monthly", "queued"],
  ]);
  expect(
    importing(await backend.libraryFolderScans()).map(({ name, step }) => [
      name,
      step,
    ]),
  ).toEqual([
    ["Sample Weekly", "running"],
    ["Sample Monthly", "cancelled"],
  ]);
});

test("starts the folder waiting its turn once Remove cancels the one counting, as the engine does", async () => {
  const { backend } = backendFor("?folders=importing");
  const importing = (states: ScanStates) =>
    states.flatMap(({ scan, task }) =>
      task.kind === "importing"
        ? [{ scan, name: task.beingAdded.name, step: task.step }]
        : [],
    );
  const before = importing(await backend.libraryFolderScans());
  const counting = before.find(({ step }) => step.kind === "running");

  await backend.cancelLibraryFolderImport(
    counting?.scan as Parameters<FakeBackend["cancelLibraryFolderImport"]>[0],
  );

  expect(
    importing(await backend.libraryFolderScans()).map(({ name, step }) => [
      name,
      step,
    ]),
  ).toEqual([
    ["Sample Weekly", { kind: "cancelled" }],
    [
      "Sample Monthly",
      { kind: "running", count: { stage: "finding", found: 0 } },
    ],
  ]);
});

const ADULT_SERIES = 17;

test("reports books added, updated and removed by a rescan when asked to", async () => {
  const { backend } = backendFor("rescan=changes");

  await backend.rescanLibraryFolder(LIBRARY_FOLDER, "untilForgotten");

  expect(
    finishedRescanOf(await backend.libraryFolderScans()).outcome,
  ).toMatchObject({ added: 2, updated: 1, moved: 0, removed: 1 });
});

test("tells a rescan and an add without counts while 18+ series are hidden", async () => {
  const { backend } = backendFor("rescan=changes");
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: true,
  });

  await backend.rescanLibraryFolder(LIBRARY_FOLDER, "untilForgotten");
  const rescanned = finishedRescanOf(await backend.libraryFolderScans());
  await backend.removeFromLibrary(
    [{ kind: "series", id: sampleSeriesId(ADULT_SERIES) }],
    false,
  );
  await backend.addLibraryFolder("untilForgotten", null);
  const added = finishedAddOf(
    (await backend.libraryFolderScans()).filter(
      (state) => state.task.kind === "adding",
    ),
  );

  expect(rescanned.outcome).toMatchObject({
    added: null,
    updated: null,
    moved: 0,
    removed: null,
  });
  expect([added.series, added.books]).toEqual([null, null]);
});

test("tells a kept scan's counts again once Screenshot mode is turned off", async () => {
  const { backend } = backendFor("rescan=changes&skipped=types");
  await backend.rescanLibraryFolder(LIBRARY_FOLDER, "untilForgotten");

  await backend.setScreenshotMode(true);
  const inScreenshotMode = finishedRescanOf(await backend.libraryFolderScans());
  await backend.setScreenshotMode(false);
  const afterwards = finishedRescanOf(await backend.libraryFolderScans());

  expect(inScreenshotMode.outcome).toMatchObject({ added: null });
  expect(inScreenshotMode.skippedTypes).toEqual([
    { fileType: "cbr", files: null, firstLocations: [] },
    { fileType: "rar", files: null, firstLocations: [] },
  ]);
  expect(afterwards.outcome).toMatchObject({ added: 2 });
  expect(
    afterwards.skippedTypes?.map(({ files, firstLocations }) => [
      files,
      firstLocations.length,
    ]),
  ).toEqual([
    [3, 3],
    [1, 1],
  ]);
});

test("counts a found library and copied files only while 18+ series are shown", async () => {
  const { backend } = backendFor("launch=first&home=library");
  const shown = await backend.foundLibrary();
  const copied = await backend.dropFiles(["/x/One.cbz"], "copy");
  await backend.setLibraryAdultContent({
    treatment: "hide",
    countsAgeRatings: false,
  });

  expect([shown?.series, copied]).toEqual([
    expect.any(Number),
    { kind: "copied", files: 1 },
  ]);
  expect(await backend.foundLibrary()).toMatchObject({
    series: null,
    books: null,
  });
  expect(await backend.dropFiles(["/x/One.cbz"], "copy")).toEqual({
    kind: "copied",
    files: null,
  });
});

test("returns whole-page panel metadata only for paths in the open sample book", async () => {
  const { backend } = backendFor();
  const book = await backend.openBook(sampleBookId(4, 1), []);
  const [page] = book.pages;
  if (page === undefined) {
    throw new Error("the sample book has no pages");
  }

  const request = { path: page.path, direction: "rightToLeft" } as const;
  expect(await backend.pagePanels(request)).toEqual({
    kind: "wholePage",
    size: page.size,
  });
  expect(
    await backend.pagePanels({ ...request, path: `${page.path}/cropped` }),
  ).toBeNull();

  await backend.closeBook(sampleBookId(4, 2), 0);
  expect(await backend.pagePanels(request)).toEqual({
    kind: "wholePage",
    size: page.size,
  });
  const reopened = await backend.openBook(book.id, []);
  await backend.closeBook(book.id, book.generation ?? 0);
  expect(await backend.pagePanels(request)).toEqual({
    kind: "wholePage",
    size: page.size,
  });
  await backend.closeBook(reopened.id, reopened.generation ?? 0);
  expect(await backend.pagePanels(request)).toBeNull();
  await backend.openBook(sampleBookId(4, 1), []);
  await backend.openBook(sampleBookId(4, 2), []);
  expect(await backend.pagePanels(request)).toBeNull();
});

type ShownAt = (x: number, y: number) => readonly [number, number];

test("turns the selected sample pixels with the page", async () => {
  const { backend } = backendFor();
  const opened = await backend.openBook(sampleBookId(4, 1), []);
  const [page] = opened.pages;
  if (page?.size == null || opened.generation == null) {
    throw new Error("the sample book has no open page");
  }
  const { width, height } = page.size;
  const { path } = page;
  const { generation } = opened;

  const pixelsTurned = async (turn: PanelTurn): Promise<ImageData> => {
    const preview = await backend.previewPanelExport({
      path,
      generation,
      x: 0,
      y: 0,
      width,
      height,
      pageWidth: width,
      pageHeight: height,
      turn,
    });
    if (preview.kind !== "ready") {
      throw new Error("the sample crop could not be rendered");
    }
    const image = new Image();
    image.src = `data:image/png;base64,${preview.pngBase64}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("the crop cannot be read");
    }
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  };
  /** How far each colour of the turned picture is, on average, from the upright pixel it should show. */
  const differenceFrom = (
    upright: ImageData,
    turned: ImageData,
    shownAt: ShownAt,
  ): number => {
    let difference = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const [across, down] = shownAt(x, y);
        const from = 4 * (y * width + x);
        const to = 4 * (down * turned.width + across);
        difference += Math.abs(
          (upright.data[from] ?? 0) - (turned.data[to] ?? 0),
        );
      }
    }
    return difference / (width * height);
  };
  const upright = await pixelsTurned("upright");
  const turns: readonly (readonly [PanelTurn, ShownAt])[] = [
    ["quarter", (x, y) => [height - 1 - y, x]],
    ["half", (x, y) => [width - 1 - x, height - 1 - y]],
    ["threeQuarters", (x, y) => [y, width - 1 - x]],
  ];
  expect(
    differenceFrom(upright, upright, (x, y) => [width - 1 - x, y]),
  ).toBeGreaterThan(1);

  for (const [turn, shownAt] of turns) {
    const turned = await pixelsTurned(turn);

    expect(turned.width).toBe(turn === "half" ? width : height);
    expect(turned.height).toBe(turn === "half" ? height : width);
    expect(differenceFrom(upright, turned, shownAt)).toBeLessThan(1);
  }
});

test.for([
  { platform: "android", share: true },
  { platform: "ios", share: true },
  { platform: "linux", share: false },
])(
  "saves a panel on $platform, and shares one only on a phone or tablet",
  async ({ platform, share }) => {
    const { backend } = backendFor(`platform=${platform}`);

    expect(await backend.panelExportCapabilities()).toEqual({
      save: true,
      share,
    });
    expect(await backend.sharePanelExport("no such preview")).toBe(
      share ? "expired" : "unavailable",
    );
  },
);

test("previews the selected sample pixels and expires the token in Screenshot mode", async () => {
  const { backend } = backendFor();
  const opened = await backend.openBook(sampleBookId(4, 1), []);
  const [page] = opened.pages;
  if (page?.size == null || opened.generation == null) {
    throw new Error("the sample book has no open page");
  }
  const request = {
    path: page.path,
    generation: opened.generation,
    x: 1,
    y: 2,
    width: 3,
    height: 5,
    pageWidth: page.size.width,
    pageHeight: page.size.height,
    turn: "upright",
  } as const;

  const preview = await backend.previewPanelExport(request);
  if (preview.kind !== "ready") {
    throw new Error("the sample crop could not be rendered");
  }
  const image = new Image();
  image.src = `data:image/png;base64,${preview.pngBase64}`;
  await image.decode();

  expect([image.naturalWidth, image.naturalHeight]).toEqual([3, 5]);
  await backend.setScreenshotMode(true);
  expect(await backend.previewPanelExport(request)).toEqual({
    kind: "expired",
  });
  const onWriting = { send: () => Promise.resolve() };
  expect(await backend.savePanelExport(preview.token, onWriting)).toBe(
    "expired",
  );

  await backend.setScreenshotMode(false);
  await backend.openBook(opened.id, []);
  expect(await backend.previewPanelExport(request)).toEqual({
    kind: "expired",
  });
});
