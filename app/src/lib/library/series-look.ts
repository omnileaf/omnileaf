import type { LibrarySeries } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { seriesStandIn } from "#lib/screenshot-mode/stand-ins.ts";

import type { CoverPath } from "./cover-url";

export type ShownCover =
  | {
      readonly kind: "picture";
      readonly path: CoverPath;
      readonly owner?: string;
    }
  | { readonly kind: "none" }
  | { readonly kind: "standIn" };

export interface SeriesLook {
  readonly title: string;
  readonly cover: ShownCover;
}

export type NamedSeries = Pick<
  LibrarySeries,
  "id" | "localNumber" | "title" | "cover"
>;

export type LookOf = (series: NamedSeries, coverOwner?: string) => SeriesLook;

export function seriesCoverOwner(id: string): string {
  return `series:${id}`;
}

export const realLook: LookOf = (
  series,
  coverOwner = seriesCoverOwner(series.id),
) => ({
  title: series.title,
  cover:
    series.cover === null
      ? { kind: "none" }
      : { kind: "picture", path: series.cover, owner: coverOwner },
});

const OUTSIDE_THE_LIBRARY = 0;

export const standInLook: LookOf = (series) => ({
  title:
    series.localNumber === OUTSIDE_THE_LIBRARY
      ? m.stand_in_unnumbered_series()
      : seriesStandIn(series.id),
  cover: { kind: "standIn" },
});
