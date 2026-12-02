import { commands, type IpcError, type ScanEnded } from "#lib/ipc/bindings.ts";

export type AddFolder = () => Promise<
  | { status: "ok"; data: ScanEnded | null }
  | { status: "error"; error: IpcError }
>;

export const addFolderKeepingResult: AddFolder = () =>
  commands.addLibraryFolder("untilForgotten");

export const addFolderOnce: AddFolder = () =>
  commands.addLibraryFolder("never");

export function linkFolder(folder: string): AddFolder {
  return () => commands.linkLibraryFolder(folder, "never");
}
