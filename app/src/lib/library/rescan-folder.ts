import {
  commands,
  type IpcError,
  type LibraryFolder,
} from "#lib/ipc/bindings.ts";

type FolderId = LibraryFolder["id"];

export type RescanFolder = (
  id: FolderId,
) => ReturnType<typeof commands.rescanLibraryFolder>;

export type Rescanned =
  | { readonly status: "ok" }
  | { readonly status: "error"; readonly error: IpcError };

const RESCAN_FAILED = "the folder could not be read again";

export const rescanFolderKeepingResult: RescanFolder = (id) =>
  commands.rescanLibraryFolder(id, "untilForgotten");

export const rescanFolderOnce: RescanFolder = (id) =>
  commands.rescanLibraryFolder(id, "never");

export async function rescanFolderReportingFailure(
  id: FolderId,
): Promise<Rescanned> {
  const rescanned = await rescanFolderOnce(id);
  if (rescanned.status === "error") {
    return rescanned;
  }
  const { failure } = rescanned.data;
  return failure === null
    ? { status: "ok" }
    : { status: "error", error: { code: failure, message: RESCAN_FAILED } };
}

export function rescanEveryFolder(): ReturnType<
  typeof commands.rescanLibraryFolders
> {
  return commands.rescanLibraryFolders();
}
