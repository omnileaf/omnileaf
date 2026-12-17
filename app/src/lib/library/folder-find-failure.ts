import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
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

export function noticeFolderFindFailure(
  notices: Pick<Notices, "show">,
  error: unknown,
): void {
  const hasNoChooser =
    isCoreFailure(error) && error.code === "folderChooserMissing";
  noticeFailureOf(
    notices,
    error,
    folderFindFailure(error),
    hasNoChooser ? {} : MAY_LAPSE,
  );
}
