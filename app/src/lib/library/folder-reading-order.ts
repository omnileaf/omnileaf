import type { LibraryFolder } from "#lib/ipc/bindings.ts";
import {
  browserPreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";
import {
  parseReadingModeChoice,
  type ReadingModeChoice,
} from "#lib/reader/reading-direction.svelte.ts";

const KEY_PREFIX = "omnileaf.readingMode.folder.";

export type FolderReadingOrder = ReadingModeChoice | "global";

export function folderReadingOrder(
  folder: LibraryFolder["id"] | null | undefined,
): ReadingModeChoice | undefined {
  return folder == null
    ? undefined
    : parseReadingModeChoice(
        new StoredPreference(
          browserPreferenceStore(),
          `${KEY_PREFIX}${folder}`,
        ).read(),
      );
}

export function saveFolderReadingOrder(
  folder: LibraryFolder["id"],
  choice: FolderReadingOrder,
): void {
  const preference = new StoredPreference(
    browserPreferenceStore(),
    `${KEY_PREFIX}${folder}`,
  );
  if (choice === "global") {
    preference.forgetIfPossible();
  } else {
    preference.writeIfPossible(choice);
  }
}
