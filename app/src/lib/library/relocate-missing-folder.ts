import { commands } from "#lib/ipc/bindings.ts";
import { leavingToLookFor } from "#lib/page/own-excursions.ts";

import type { RelocateFolder } from "./folder-finder.svelte";

/** Coming back from the picker rescans the folder looked for unless one was chosen and read, since its drive may have been put back in with nothing chosen. */
export const relocateMissingFolder: RelocateFolder = leavingToLookFor(
  ({ folder }) => commands.relocateLibraryFolder(folder.id),
  ({ folder }) => folder.id,
  (relocated) => relocated.status === "error" || relocated.data === null,
);
