import type {
  FolderProblem,
  LibraryCategory,
  LibraryFolder,
  MissingFolder,
  StandInKind as NumberedKind,
} from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { standInNumbers } from "./stand-in-numbers.ts";

export type StandInKind =
  "series" | "folder" | "file" | "writer" | "category" | "server";

const STAND_IN_NAMES = {
  series: m.stand_in_series,
  folder: m.stand_in_folder,
  file: m.stand_in_file,
  writer: m.stand_in_writer,
  category: m.stand_in_category,
  server: m.stand_in_server,
} satisfies Record<StandInKind, (inputs: { number: string }) => string>;

const UNNUMBERED_NAMES = {
  series: m.stand_in_unnumbered_series,
  folder: m.stand_in_unnumbered_folder,
  file: m.stand_in_unnumbered_file,
  writer: m.stand_in_unnumbered_writer,
  category: m.stand_in_unnumbered_category,
  server: m.stand_in_unnumbered_server,
} satisfies Record<StandInKind, () => string>;

const NUMBERED_KINDS = {
  series: "series",
  folder: "folder",
  file: "file",
  writer: "person",
  category: "category",
  server: "server",
} as const satisfies Record<StandInKind, NumberedKind>;

const MINIMUM_DIGITS = 2;

export function standInNumber(number: number): string {
  return new Intl.NumberFormat(getLocale(), {
    minimumIntegerDigits: MINIMUM_DIGITS,
    useGrouping: false,
  }).format(number);
}

/** A stand-in whose number the library has not given yet shows the kind's word alone, never a number of its own making. */
export function standInName(
  kind: StandInKind,
  ownNumber: number | undefined,
): string {
  return ownNumber === undefined
    ? UNNUMBERED_NAMES[kind]()
    : STAND_IN_NAMES[kind]({ number: standInNumber(ownNumber) });
}

function numberedStandIn(kind: StandInKind, name: string): string {
  return standInName(kind, standInNumbers.numberOf(NUMBERED_KINDS[kind], name));
}

export function seriesStandIn(id: string): string {
  return numberedStandIn("series", id);
}

export function folderStandIn(name: string): string {
  return numberedStandIn("folder", name);
}

export function fileStandIn(name: string): string {
  return numberedStandIn("file", name);
}

export function writerStandIn(name: string): string {
  return numberedStandIn("writer", name);
}

export function categoryStandIn(id: string): string {
  return numberedStandIn("category", id);
}

export function standInCategory(category: LibraryCategory): LibraryCategory {
  return { ...category, name: categoryStandIn(category.id) };
}

/** A category made but not saved yet has no number until the library keeps it. */
export const DRAFT_CATEGORY_STAND_IN: NameOf = () =>
  m.stand_in_unnumbered_category();

export function serverStandIn(name: string): string {
  return numberedStandIn("server", name);
}

const PLACE_SEPARATORS = /( › |[/\\])/;

export function placeStandIn(place: string): string {
  return place
    .split(PLACE_SEPARATORS)
    .map((part, index) =>
      index % 2 === 1 || part === "" ? part : folderStandIn(part),
    )
    .join("");
}

export function tagStandIn(name: string): string {
  const number = standInNumbers.numberOf("tag", name);
  return number === undefined
    ? m.stand_in_unnumbered_tag()
    : m.stand_in_tag({
        number: new Intl.NumberFormat(getLocale()).format(number),
      });
}

function standInProblem(problem: FolderProblem): FolderProblem {
  return "share" in problem
    ? {
        ...problem,
        share: {
          server: serverStandIn(problem.share.server),
          name: placeStandIn(problem.share.name),
        },
      }
    : problem;
}

export function standInFolder(folder: LibraryFolder): LibraryFolder {
  return {
    ...folder,
    name: folderStandIn(folder.name),
    location: placeStandIn(folder.location),
  };
}

export function libraryFolderShown(
  folder: LibraryFolder,
  usesStandIns: boolean,
): LibraryFolder {
  return usesStandIns ? standInFolder(folder) : folder;
}

export function standInMissingFolder(missing: MissingFolder): MissingFolder {
  return {
    ...missing,
    folder: standInFolder(missing.folder),
    problem: standInProblem(missing.problem),
  };
}

export type NameOf = (name: string) => string;

export const OWN_NAME: NameOf = (name) => name;
