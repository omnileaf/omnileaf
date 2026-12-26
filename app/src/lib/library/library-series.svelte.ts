import {
  commands,
  type LibraryListing,
  type LibrarySection,
  type LibrarySeries,
} from "#lib/ipc/bindings.ts";
import {
  type KeptPages,
  PagedList,
  type PageResult,
  type ReadFirst,
  type LongRead,
} from "#lib/paging/paged-list.svelte.ts";

export type SeriesCursor = NonNullable<
  Parameters<typeof commands.librarySeries>[0]
>;

export type KeptSeries = KeptPages<LibrarySeries, SeriesCursor>;

export type ReadFirstSeries = ReadFirst<LibrarySeries, SeriesCursor>;

type SeriesAnswer = Awaited<ReturnType<typeof commands.librarySeries>>;

export function seriesPage(
  answer: SeriesAnswer,
): PageResult<LibrarySeries, SeriesCursor> {
  return answer.status === "ok"
    ? {
        status: "ok",
        data: { items: answer.data.series, next: answer.data.next },
      }
    : answer;
}

export type ListSeries = (
  after: SeriesCursor | null,
) => ReturnType<typeof commands.librarySeries>;

/** As many series as the core lists on a page. */
const SERIES_ON_A_PAGE = 50;

export type ReadSeriesThrough = LongRead<
  LibrarySeries,
  SeriesCursor
>["readThrough"];

export async function seriesThrough(
  section: LibrarySection,
  rows: number,
  listing: LibraryListing,
): ReturnType<ReadSeriesThrough> {
  return seriesPage(
    await commands.librarySeriesThrough(section, rows, listing),
  );
}

export function librarySeriesList(
  listSeries: ListSeries,
  kept?: KeptSeries,
  readThrough?: ReadSeriesThrough,
  untilMovable?: () => Promise<void>,
): PagedList<LibrarySeries, SeriesCursor> {
  return new PagedList(
    async (after) => seriesPage(await listSeries(after)),
    kept,
    {
      untilMovable,
      longRead:
        readThrough === undefined
          ? undefined
          : { beyondRows: SERIES_ON_A_PAGE, readThrough },
    },
  );
}
