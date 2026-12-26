import {
  commands,
  type IpcError,
  type LibraryListing,
  type LibrarySection,
  type LibraryTabId,
  type SeriesPage,
} from "#lib/ipc/bindings.ts";

import {
  type KeptSeries,
  librarySeriesList,
  type ListSeries,
  seriesPage,
  seriesThrough,
} from "./library-series.svelte.ts";
import {
  type CountSeries,
  LibrarySeriesCount,
} from "./library-series-count.svelte.ts";
import type { SeriesIdsRead } from "./whole-tab-picking.ts";

const NOTHING_NEW: { status: "ok"; data: SeriesPage } = {
  status: "ok",
  data: { series: [], next: null },
};
const NONE_NEW = { status: "ok", data: 0 } as const;
const NO_IDS: SeriesIdsRead = { status: "ok", data: [] };

function seriesOf(tab: LibraryTabId, listing: LibraryListing): ListSeries {
  switch (tab.kind) {
    case "newChapters":
      return () => Promise.resolve(NOTHING_NEW);
    case "all":
      return (after) => commands.librarySeries(after, listing);
    case "category":
      return (after) => commands.categorySeries(tab.id, after, listing);
  }
}

/** The part of the Library a tab lists, which is none for the one a local library leaves empty. */
export function sectionOf(tab: LibraryTabId): LibrarySection | undefined {
  switch (tab.kind) {
    case "newChapters":
      return undefined;
    case "all":
      return { kind: "all" };
    case "category":
      return { kind: "category", id: tab.id };
  }
}

export function countOf(
  tab: LibraryTabId,
  listing: LibraryListing,
): CountSeries {
  switch (tab.kind) {
    case "newChapters":
      return () => Promise.resolve(NONE_NEW);
    case "all":
      return () => commands.librarySeriesCount(listing.filter);
    case "category":
      return () => commands.categorySeriesCount(tab.id, listing.filter);
  }
}

export interface TabReads {
  readonly listedBy: () => LibraryListing;
  readonly onFailure: (error: IpcError) => void;
  /** Waits until the covers shown may move. */
  readonly untilMovable?: (() => Promise<void>) | undefined;
}

export interface KeptTabPage {
  readonly tab: LibraryTabId;
  readonly series: KeptSeries;
  readonly count: number | undefined;
}

export class TabPage {
  readonly series: ReturnType<typeof librarySeriesList>;
  readonly count: LibrarySeriesCount;
  #tab: LibraryTabId;
  readonly #listedBy: TabReads["listedBy"];

  constructor(
    tab: LibraryTabId,
    { listedBy, onFailure, untilMovable }: TabReads,
    kept?: KeptTabPage,
  ) {
    this.#tab = tab;
    this.#listedBy = listedBy;
    this.series = librarySeriesList(
      (after) => seriesOf(this.#tab, listedBy())(after),
      kept?.series,
      (rows) => {
        const section = sectionOf(this.#tab);
        return section === undefined
          ? Promise.resolve(seriesPage(NOTHING_NEW))
          : seriesThrough(section, rows, listedBy());
      },
      untilMovable,
    );
    this.count = new LibrarySeriesCount(
      () => countOf(this.#tab, listedBy())(),
      onFailure,
      kept?.count,
    );
  }

  get tab(): LibraryTabId {
    return this.#tab;
  }

  /** Reads the id of every series the tab lists and can open, loaded or not. */
  seriesIds(): Promise<SeriesIdsRead> {
    const section = sectionOf(this.#tab);
    return section === undefined
      ? Promise.resolve(NO_IDS)
      : commands.librarySeriesIds(section, this.#listedBy().filter);
  }

  kept(shown: number): KeptTabPage | undefined {
    const series = this.series.pagesThroughShown(shown);
    return series === undefined
      ? undefined
      : { tab: this.#tab, series, count: this.count.count };
  }

  showing(tab: LibraryTabId): this {
    this.#tab = tab;
    this.count.clear();
    return this;
  }
}
