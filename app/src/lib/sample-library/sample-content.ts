import type {
  AdultTreatment,
  LibraryTab,
  Platform,
} from "#lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";

import type { SampleBackupsMade } from "./sample-backups.ts";
import { DESIGN_CONTENT } from "./sample-design-content.ts";
import {
  DESIGN_VARIANT_KINDS,
  DESIGN_VARIANTS,
} from "./sample-design-variants.ts";
import {
  type SampleFile,
  type SampleSeries,
  sampleLibrary,
} from "./sample-library.ts";
import {
  type FileContent,
  SAMPLE_FILE_CONTENT,
  TROUBLED_FOLDERS,
} from "./sample-states.ts";

export const CONTENT_KINDS = [
  "sample",
  "designs",
  ...DESIGN_VARIANT_KINDS,
] as const;

export type ContentKind = (typeof CONTENT_KINDS)[number];

export type HarbourChapters = ReadonlyMap<number, ReadonlyMap<number, string>>;

export interface HistoryPlace {
  readonly series: number;
  readonly book: number;
  readonly isFinished: boolean;
  readonly at?: {
    readonly daysAgo: number;
    readonly hour: number;
    readonly minute: number;
  };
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
  readonly waiting: {
    readonly name: string;
    readonly location: string;
  };
}

export interface LinkedFolder {
  readonly id: string;
  readonly name: string;
  readonly location: string;
  readonly series: ReadonlySet<number>;
  /** How many books the folder holds, where the designs name a count the shelf does not add up to. */
  readonly books?: number;
  /** How many series the folder holds, where the designs name a count the shelf does not add up to; answered whatever filter is asked for. */
  readonly seriesCount?: number;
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
  readonly linkedFolders: readonly LinkedFolder[];
  readonly missingFolderSeries: ReadonlySet<number> | null;
  readonly file: FileContent;
  readonly reportLog: readonly string[] | null;
  /** The series that have downloaded copies, or null for the ordinary sample's own. */
  readonly downloadedSeries: ReadonlySet<number> | null;
  /** The place a picked home folder is at, or null for the ordinary sample's own. */
  readonly pickedHome: string | null;
  /** The titles a search for harbour finds chapters under, by series and position, or null for the ordinary sample's own. */
  readonly searchChapters: HarbourChapters | null;
  /** The library's tabs in their kept order, or null for a new library's own. */
  readonly libraryTabs: readonly LibraryTab[] | null;
  /** The backups a library has made and what its home folder is called, or null for the ordinary sample's own. */
  readonly backups: {
    readonly made: SampleBackupsMade;
    readonly homeName: string;
  } | null;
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
  linkedFolders: [],
  missingFolderSeries: null,
  file: SAMPLE_FILE_CONTENT,
  reportLog: null,
  downloadedSeries: null,
  pickedHome: null,
  searchChapters: null,
  libraryTabs: null,
  backups: null,
};

export function contentFor(kind: ContentKind): SampleContent {
  switch (kind) {
    case "sample":
      return SAMPLE_CONTENT;
    case "designs":
      return DESIGN_CONTENT;
    default:
      return DESIGN_VARIANTS[kind];
  }
}
