import { commands } from "#lib/ipc/bindings.ts";
import { leavingTheApp } from "#lib/page/own-excursions.ts";

export type AddFolder = () => ReturnType<typeof commands.addLibraryFolder>;

export const addFolderKeepingResult: AddFolder = leavingTheApp(() =>
  commands.addLibraryFolder("untilForgotten"),
);

export const addFolderOnce: AddFolder = leavingTheApp(() =>
  commands.addLibraryFolder("never"),
);

export function linkFolder(folder: string): AddFolder {
  return () => commands.linkLibraryFolder(folder, "never");
}
