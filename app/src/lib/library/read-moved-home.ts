import type { LibraryFolder } from "#lib/ipc/bindings.ts";

import type { LibraryFolders } from "./library-folders.svelte";
import type { Rescans } from "./rescans.svelte";

export async function readMovedHome(
  folders: LibraryFolders,
  rescans: Rescans,
  moved: LibraryFolder["id"],
): Promise<LibraryFolder | undefined> {
  await folders.load();
  const folder = folders.withId(moved);
  if (folder === undefined) {
    return undefined;
  }
  const end = await rescans.rescan(folder);
  await folders.load();
  return end === "failed" ? folder : undefined;
}
