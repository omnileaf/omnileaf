import type { LibraryFolder } from "#lib/ipc/bindings.ts";
import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

import { folderTitle } from "./folder-title.ts";

export function shownFolderName(
  folder: Pick<LibraryFolder, "kind" | "name">,
  usesStandIns: boolean,
): string {
  return usesStandIns ? folderStandIn(folder.name) : folderTitle(folder);
}
