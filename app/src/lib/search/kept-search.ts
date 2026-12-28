import type {
  AdultContent,
  ChapterHit,
  ChapterHitPage,
  FoundSeries,
  LibrarySearch,
  LibraryView,
} from "#lib/ipc/bindings.ts";
import type { SeriesCursor } from "#lib/library/library-series.svelte.ts";
import type { KeptPages } from "#lib/paging/paged-list.svelte.ts";

import type { AskedFor } from "./search-query.svelte.ts";

export type ChapterCursor = NonNullable<ChapterHitPage["next"]>;

interface KeptChapters {
  readonly pages: KeptPages<ChapterHit, ChapterCursor>;
  readonly total: number | null;
}

interface KeptAnswer {
  readonly series: KeptPages<FoundSeries, SeriesCursor>;
  readonly count: number;
  /** Absent where Search lists no chapter titles. */
  readonly chapters: KeptChapters | undefined;
}

/** Search as it was left, with the answer to the words then in its field. */
export interface KeptSearch {
  readonly asked: AskedFor;
  readonly search: LibrarySearch;
  /** Absent while a part of it was still on its way, had failed or is out of date, when the words are searched for again. */
  readonly answer: KeptAnswer | undefined;
  readonly showsEveryChapter: boolean;
  readonly activeKey: string | undefined;
  readonly adultContent: AdultContent | undefined;
  readonly view: LibraryView | undefined;
}

export function withoutAnswer(kept: KeptSearch): KeptSearch {
  return { ...kept, answer: undefined };
}
