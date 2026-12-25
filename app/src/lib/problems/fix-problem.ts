import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import {
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "#lib/backups/backup-work.svelte.ts";
import { BackupsPage } from "#lib/backups/backups-page.svelte.ts";
import { commands, type MissingFolder } from "#lib/ipc/bindings.ts";
import { leavingToShow } from "#lib/page/own-excursions.ts";
import type { FolderFinder } from "#lib/library/folder-finder.svelte.ts";
import { rescanFolderReportingFailure } from "#lib/library/rescan-folder.ts";
import { shownFolderName } from "#lib/library/shown-folder-name.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { showsLibraryFolders } from "#lib/page/show-file.ts";
import {
  MAY_LAPSE,
  noticeFailure,
  noticeIfFailed,
  type Outcome,
} from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";
import type { ScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

import type { Problem } from "./needs-attention.svelte";

export async function fixProblem(
  problem: Problem,
  finder: Pick<FolderFinder, "find">,
  notices: Pick<Notices, "show">,
  screenshotMode: Pick<ScreenshotMode, "isOn">,
  works: PageBackupWork = UNFOLLOWED_WORK,
): Promise<void> {
  if (problem.kind === "lowSpace") {
    await goto(resolve("/(app)/settings/storage"));
    return;
  }
  if (problem.kind === "backupsStopped") {
    await (problem.stopped.attention.kind === "folder"
      ? goto(resolve("/(app)/settings/library"))
      : new BackupsPage(
          commands,
          () => ({
            show: (notice) => {
              notices.show(notice);
            },
            withdraw: () => undefined,
          }),
          undefined,
          works,
        ).backUpNow());
    return;
  }
  const fixed = await fixFolder(problem.missing, finder);
  const title = notFixedWords(problem.missing, screenshotMode.isOn);
  if (fixed.status === "failed") {
    noticeFailure(notices, title, MAY_LAPSE);
  } else {
    noticeIfFailed(notices, fixed, title, MAY_LAPSE);
  }
}

export function notFixedWords(
  { folder, problem }: MissingFolder,
  usesStandIns: boolean,
): string {
  const name = shownFolderName(folder, usesStandIns);
  switch (problem.kind) {
    case "needsSignIn":
      return m.missing_sign_in_failed_title({ name });
    case "looksEmpty":
      return m.library_show_folder_failed({ name });
    default:
      return m.library_rescan_failed({ name });
  }
}

async function fixFolder(
  missing: MissingFolder,
  finder: Pick<FolderFinder, "find">,
): Promise<Outcome | { readonly status: "failed" }> {
  switch (missing.problem.kind) {
    case "needsSignIn": {
      const signedIn = await commands.signInToLibraryFolder(missing.folder.id);
      return signedIn.status === "ok" && signedIn.data === "failed"
        ? { status: "failed" }
        : signedIn;
    }
    case "needsMounting":
      return rescanFolderReportingFailure(missing.folder.id);
    case "looksEmpty":
      if (showsLibraryFolders(currentPlatform())) {
        return leavingToShow(
          commands.showLibraryFolderInFileManager,
          (_shown, id) => id,
        )(missing.folder.id);
      }
      finder.find(missing);
      return { status: "ok" };
    default:
      finder.find(missing);
      return { status: "ok" };
  }
}
