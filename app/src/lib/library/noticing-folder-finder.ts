import { commands } from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { leavingTheApp } from "#lib/page/own-excursions.ts";

import { FolderFinder } from "./folder-finder.svelte";
import { noticeFolderFindFailure } from "./folder-find-failure.ts";
import {
  noticeFolderBack,
  noticeFolderStillMissing,
} from "./missing-folder-notices.ts";

export function noticingFolderFinder(
  notices: Notices,
  onSettled: () => Promise<void>,
  usesStandIns: () => boolean,
): FolderFinder {
  return new FolderFinder(
    leavingTheApp(({ folder }) => commands.relocateLibraryFolder(folder.id)),
    {
      onError: (error) => {
        noticeFolderFindFailure(notices, error);
      },
      onShareStillUnreachable: (missing) => {
        void noticeFolderStillMissing(notices, missing, usesStandIns());
      },
      onShareBack: (missing) => {
        void noticeFolderBack(notices, missing, usesStandIns());
      },
      onSettled,
    },
  );
}
