import type { AdultTreatment, Platform } from "#lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";

import { DESIGN_CONTENT } from "./sample-design-content.ts";
import {
  type SampleFile,
  type SampleSeries,
  sampleLibrary,
} from "./sample-library.ts";
import { TROUBLED_FOLDERS } from "./sample-states.ts";

export const CONTENT_KINDS = ["sample", "designs"] as const;

export type ContentKind = (typeof CONTENT_KINDS)[number];

export interface HistoryPlace {
  readonly series: number;
  readonly book: number;
  readonly isFinished: boolean;
}

export interface TroubledFolders {
  readonly empty: {
    readonly id: string;
    readonly name: string;
    readonly location: string;
  };
  readonly counting: {
    readonly name: string;
    readonly location: string;
    readonly found: number;
  };
}

export interface SampleContent {
  readonly shelf: (sixthVolume: SampleFile) => SampleSeries[];
  readonly adultSeries: ReadonlySet<number>;
  readonly adultTreatment: AdultTreatment;
  readonly categories: ReadonlyMap<string, ReadonlySet<number>>;
  readonly history: readonly HistoryPlace[] | null;
  readonly libraryFolder: { readonly name: string; readonly location: string };
  readonly homeLocations: Partial<Record<Platform, string>>;
  readonly troubledFolders: TroubledFolders;
  readonly recentSearches: readonly string[];
}

const SAMPLE_CONTENT: SampleContent = {
  shelf: sampleLibrary,
  adultSeries: new Set([13, 17]),
  adultTreatment: NEW_ADULT_CONTENT.treatment,
  categories: new Map(),
  history: null,
  libraryFolder: { name: "Sample Comics", location: "/media/Sample Comics" },
  homeLocations: {},
  troubledFolders: TROUBLED_FOLDERS,
  recentSearches: [],
};

export function contentFor(kind: ContentKind): SampleContent {
  return kind === "designs" ? DESIGN_CONTENT : SAMPLE_CONTENT;
}
