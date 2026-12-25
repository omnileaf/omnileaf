import type { LibraryListing, LibrarySection } from "./bindings.ts";
import type { FakeBackend, Wire } from "./fake-backend.ts";

type SeriesPage = Awaited<ReturnType<FakeBackend["librarySeries"]>>;
type Section = Wire<LibrarySection>;

type SectionReads = Pick<
  FakeBackend,
  "librarySeriesPlace" | "librarySeriesThrough" | "librarySeriesIds"
>;

const EVERYTHING: LibraryListing["filter"] = {
  unread: "any",
  started: "any",
  finished: "any",
  formats: [],
  languages: [],
  tags: [],
  adult: "any",
  bookmarked: "any",
  smart: [],
};

class LeftToItsLists extends Error {
  constructor() {
    super("the fake backend reads sections only once installed");
  }
}

function leftToItsLists(): never {
  throw new LeftToItsLists();
}

/** Stands for a backend that answers for the parts of the Library from its own lists, whichever of those a test replaces. */
export const FROM_ITS_LISTS: SectionReads = {
  librarySeriesPlace: leftToItsLists,
  librarySeriesThrough: leftToItsLists,
  librarySeriesIds: leftToItsLists,
};

function pageOf(
  backend: FakeBackend,
  section: Section,
  after: string | null,
  listing: LibraryListing,
): SeriesPage | Promise<SeriesPage> {
  switch (section.kind) {
    case "all":
      return backend.librarySeries(after, listing);
    case "category":
      return backend.categorySeries(section.id, after, listing);
    case "categoryless":
      return backend.categorylessSeries(after, listing);
    case "folder":
      return backend.folderSeries(section.id, after, listing);
    case "writer":
      return backend.writerSeries(section.name, after, listing);
    case "writerless":
      return backend.writerlessSeries(after, listing);
  }
}

async function readThrough(
  backend: FakeBackend,
  section: Section,
  rows: number,
  listing: LibraryListing,
): Promise<SeriesPage> {
  const series: SeriesPage["series"] = [];
  let next: string | null = null;
  do {
    const page = await pageOf(backend, section, next, listing);
    series.push(...page.series);
    next = page.next;
  } while (next !== null && series.length < rows);
  return { series, next };
}

async function placeOf(
  backend: FakeBackend,
  section: Section,
  wanted: string,
  listing: LibraryListing,
): Promise<number | null> {
  const everyone = await readThrough(
    backend,
    { kind: "all" },
    Number.POSITIVE_INFINITY,
    { ...listing, filter: EVERYTHING },
  );
  const at = everyone.series.findIndex(({ id }) => id === wanted);
  if (at === -1) {
    return null;
  }
  const before = new Set(everyone.series.slice(0, at).map(({ id }) => id));
  const listed = await readThrough(
    backend,
    section,
    Number.POSITIVE_INFINITY,
    listing,
  );
  return listed.series.filter(({ id }) => before.has(id)).length;
}

async function orFromItsLists<Answer>(
  own: () => Answer | Promise<Answer>,
  fromItsLists: () => Promise<Answer>,
): Promise<Answer> {
  try {
    return await own();
  } catch (error) {
    if (error instanceof LeftToItsLists) {
      return fromItsLists();
    }
    throw error;
  }
}

async function idsOf(
  backend: FakeBackend,
  section: Section,
  filter: LibraryListing["filter"],
): Promise<string[]> {
  const listed = await readThrough(backend, section, Number.POSITIVE_INFINITY, {
    filter,
    sort: { by: "title", direction: "ascending" },
  });
  return listed.series
    .filter(({ isConnected }) => isConnected)
    .map(({ id }) => id);
}

/** Answers for the parts of the Library by reading the backend's own lists, unless it has answers of its own, however those are wrapped. */
export function answeringForSections(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    librarySeriesPlace: (section, series, listing) =>
      orFromItsLists(
        () => backend.librarySeriesPlace(section, series, listing),
        () => placeOf(backend, section, series, listing),
      ),
    librarySeriesThrough: (section, rows, listing) =>
      orFromItsLists(
        () => backend.librarySeriesThrough(section, rows, listing),
        () => readThrough(backend, section, rows, listing),
      ),
    librarySeriesIds: (section, filter) =>
      orFromItsLists(
        () => backend.librarySeriesIds(section, filter),
        () => idsOf(backend, section, filter),
      ),
  };
}
