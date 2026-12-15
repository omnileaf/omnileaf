import { commands } from "#lib/ipc/bindings.ts";

export type AddFolder = () => ReturnType<typeof commands.addLibraryFolder>;

export const addFolderKeepingResult: AddFolder = () =>
  commands.addLibraryFolder("untilForgotten");

export const addFolderOnce: AddFolder = () =>
  commands.addLibraryFolder("never");

export function linkFolder(folder: string): AddFolder {
  return () => commands.linkLibraryFolder(folder, "never");
}
