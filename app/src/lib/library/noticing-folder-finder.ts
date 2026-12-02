import { commands } from "#lib/ipc/bindings.ts";
import { noticeFailureOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";

import { FolderFinder } from "./folder-finder.svelte";
import { folderFindFailure } from "./folder-find-failure.ts";
import {
  noticeFolderBack,
  noticeFolderStillMissing,
} from "./missing-folder-notices.ts";

export function noticingFolderFinder(
  notices: Notices,
  onSettled: () => Promise<void>,
): FolderFinder {
  return new FolderFinder(
    ({ folder }) => commands.relocateLibraryFolder(folder.id),
    {
      onError: (error) => {
        noticeFailureOf(notices, error, folderFindFailure(error));
      },
      onShareStillUnreachable: (missing) => {
        noticeFolderStillMissing(notices, missing);
      },
      onShareBack: (missing) => {
        noticeFolderBack(notices, missing);
      },
      onSettled,
    },
  );
}
