import type {
  FolderProblem,
  LibraryCategory,
  LibraryFolder,
  MissingFolder,
} from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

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

const MINIMUM_DIGITS = 2;

export function standInNumber(number: number): string {
  return new Intl.NumberFormat(getLocale(), {
    minimumIntegerDigits: MINIMUM_DIGITS,
    useGrouping: false,
  }).format(number);
}

export function standInName(kind: StandInKind, ownNumber: number): string {
  return STAND_IN_NAMES[kind]({ number: standInNumber(ownNumber) });
}

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const STAND_IN_NUMBERS = 999;

function fnv1a(text: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME) >>> 0;
  }
  return hash;
}

export function standInNumberFor(id: string): number {
  return (fnv1a(id) % STAND_IN_NUMBERS) + 1;
}

/** A folder's stand-in, drawn from its name since a folder shows by name wherever it appears. */
export function folderStandIn(name: string): string {
  return standInName("folder", standInNumberFor(name));
}

const EXTENSION = /\.[^.\s]+$/;

export function fileStandIn(name: string): string {
  const extension = EXTENSION.exec(name)?.[0] ?? "";
  return `${standInName("file", standInNumberFor(name))}${extension}`;
}

export function writerStandIn(name: string): string {
  return standInName("writer", standInNumberFor(name));
}

export function categoryStandIn(id: string): string {
  return standInName("category", standInNumberFor(id));
}

export function standInCategory(category: LibraryCategory): LibraryCategory {
  return { ...category, name: categoryStandIn(category.id) };
}

export function serverStandIn(name: string): string {
  return standInName("server", standInNumberFor(name));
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

export function tagStandIn(position: number): string {
  return m.stand_in_tag({
    number: new Intl.NumberFormat(getLocale()).format(position + 1),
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

export function tagStandIns(tags: readonly string[]): NameOf {
  const positions = new Map<string, number>();
  for (const tag of tags) {
    positions.set(tag, positions.get(tag) ?? positions.size);
  }
  return (tag) => {
    const position = positions.get(tag) ?? positions.size;
    positions.set(tag, position);
    return tagStandIn(position);
  };
}
