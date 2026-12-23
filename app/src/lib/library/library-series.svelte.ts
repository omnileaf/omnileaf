import type { commands, LibrarySeries } from "#lib/ipc/bindings.ts";
import {
  type KeptPages,
  PagedList,
  type PageResult,
  type ReadFirst,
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

export function librarySeriesList(
  listSeries: ListSeries,
  kept?: KeptSeries,
): PagedList<LibrarySeries, SeriesCursor> {
  return new PagedList(
    async (after) => seriesPage(await listSeries(after)),
    kept,
  );
}
