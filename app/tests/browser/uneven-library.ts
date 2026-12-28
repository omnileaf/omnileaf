import { setTimeout as delay } from "node:timers/promises";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryFilter,
  type LibraryListing,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND } from "./fixtures.ts";
import { pagedSeries, type WireSeries } from "./series-catalog.ts";

export const TWO_LINES = "A Much Longer Title That Needs Two Lines";

type Written = Readonly<Partial<Record<string, readonly WireSeries[]>>>;

/** The part of a section that tells which writer's it is, if any. */
interface Section {
  readonly kind: string;
  readonly name?: string;
}

interface Holdings {
  readonly series: readonly WireSeries[];
  readonly written?: Written;
}

function listed(
  filter: LibraryFilter,
  among: readonly WireSeries[],
): readonly WireSeries[] {
  return filter.started === "hide"
    ? among.filter(({ localNumber }) => localNumber % 3 !== 0)
    : among;
}

/** A library whose series a test can change as a scan would, answering with whatever it holds when asked. */
export class UnevenLibrary {
  view: LibraryView = DEFAULT_LIBRARY_VIEW;
  listing: LibraryListing = NEW_LIBRARY_LISTING;
  timesCounted = 0;
  /** How much longer the series take to be read than their count. */
  readsTakeMs = 0;
  #holds: Required<Holdings>;

  constructor({ series, written = {} }: Holdings) {
    this.#holds = { series, written };
  }

  get holds(): Required<Holdings> {
    return this.#holds;
  }

  reset({ series, written = {} }: Holdings): void {
    this.view = DEFAULT_LIBRARY_VIEW;
    this.listing = NEW_LIBRARY_LISTING;
    this.readsTakeMs = 0;
    this.#holds = { series, written };
  }

  /** Puts the series of every writer, and of the whole library, through the same change. */
  change(by: (series: readonly WireSeries[]) => readonly WireSeries[]): void {
    this.#holds = {
      series: by(this.#holds.series),
      written: Object.fromEntries(
        Object.entries(this.#holds.written).map(([name, series = []]) => [
          name,
          by(series),
        ]),
      ),
    };
  }

  async #read<Result>(answer: () => Result | Promise<Result>): Promise<Result> {
    if (this.readsTakeMs > 0) {
      await delay(this.readsTakeMs);
    }
    return await answer();
  }

  #in(section: Section): readonly WireSeries[] {
    return section.name !== undefined
      ? (this.#holds.written[section.name] ?? [])
      : this.#holds.series;
  }

  backend() {
    const writtenBy = (name: string) => this.#holds.written[name] ?? [];
    return {
      ...DEFAULT_BACKEND,
      librarySeries: (after, listing) =>
        this.#read(() =>
          pagedSeries(() => listed(listing.filter, this.#holds.series))(
            after,
            listing,
          ),
        ),
      librarySeriesPlace: (section, series, listing) => {
        const all = this.#in(section);
        const at = all.findIndex(({ id }) => id === series);
        return listed(listing.filter, all.slice(0, at)).length;
      },
      librarySeriesThrough: (section, rows, listing) =>
        this.#read(() => {
          const all = listed(listing.filter, this.#in(section));
          return {
            series: all.slice(0, rows),
            next: rows < all.length ? String(rows) : null,
          };
        }),
      librarySeriesCount: (filter) => {
        this.timesCounted += 1;
        return listed(filter, this.#holds.series).length;
      },
      libraryWriters: () => ({
        writers: Object.entries(this.#holds.written).map(([name, series]) => ({
          name,
          seriesCount: series?.length ?? 0,
        })),
        next: null,
      }),
      writerSeries: (name, after, listing) =>
        this.#read(() =>
          pagedSeries(() => listed(listing.filter, writtenBy(name)))(
            after,
            listing,
          ),
        ),
      writerSeriesCount: (name, filter) =>
        listed(filter, writtenBy(name)).length,
      writerlessSeries: () => ({ series: [], next: null }),
      writerlessSeriesCount: () => 0,
      libraryListing: () => this.listing,
      setLibraryListing: (listing) => {
        this.listing = listing;
        return null;
      },
      libraryView: () => this.view,
      setLibraryView: (view) => {
        this.view = view;
        return null;
      },
    } satisfies FakeBackend;
  }
}
