import { commands, type FolderToLink } from "#lib/ipc/bindings.ts";
import { leavingTheApp } from "#lib/page/own-excursions.ts";

/** Adds a folder, picked from where a folder linked before was when there is one. */
export type AddFolder = (
  linkedBefore?: FolderToLink,
) => ReturnType<typeof commands.addLibraryFolder>;

export const addFolderKeepingResult: AddFolder = leavingTheApp((linkedBefore) =>
  commands.addLibraryFolder("untilForgotten", linkedBefore ?? null),
);

export const addFolderOnce: AddFolder = leavingTheApp((linkedBefore) =>
  commands.addLibraryFolder("never", linkedBefore ?? null),
);

export function linkFolder(folder: string): AddFolder {
  return () => commands.linkLibraryFolder(folder, "never");
}
