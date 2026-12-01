import type { LibraryFolder } from "#lib/ipc/bindings.ts";

import type { LibraryFolders } from "./library-folders.svelte";
import type { Rescans } from "./rescans.svelte";

export async function readMovedHome(
  folders: LibraryFolders,
  rescans: Rescans,
  moved: LibraryFolder["id"],
): Promise<void> {
  await folders.load();
  const folder = folders.withId(moved);
  if (folder === undefined) {
    return;
  }
  await rescans.rescan(folder);
  await folders.load();
}
