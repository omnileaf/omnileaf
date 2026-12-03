import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { m } from "#lib/paraglide/messages.js";

export function folderFindFailure(error: unknown): string {
  const code = isCoreFailure(error) ? error.code : undefined;
  switch (code) {
    case "folderUnreadable":
      return m.library_folder_unreadable_title();
    case "folderChooserMissing":
      return m.library_folder_chooser_missing_title();
    default:
      return m.missing_find_failed();
  }
}
