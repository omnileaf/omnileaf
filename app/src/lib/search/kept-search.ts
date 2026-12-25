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
  readonly isExpanded: boolean;
}

/** Search as it was left, with the answers to the words then in its field. */
export interface KeptSearch {
  readonly asked: AskedFor;
  readonly search: LibrarySearch;
  readonly series: KeptPages<FoundSeries, SeriesCursor>;
  readonly count: number;
  /** Absent where Search lists no chapter titles. */
  readonly chapters: KeptChapters | undefined;
  readonly activeKey: string | undefined;
  readonly adultContent: AdultContent | undefined;
  readonly view: LibraryView | undefined;
}
