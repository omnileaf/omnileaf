import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { commands, type MissingFolder } from "#lib/ipc/bindings.ts";
import type { FolderFinder } from "#lib/library/folder-finder.svelte.ts";
import { rescanFolderWithProgress } from "#lib/library/rescan-folder.ts";
import { shownFolderName } from "#lib/library/shown-folder-name.ts";
import { noticeIfFailed, type Outcome } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import type { Problem } from "./needs-attention.svelte";

export async function fixProblem(
  problem: Problem,
  finder: Pick<FolderFinder, "find">,
  notices: Pick<Notices, "show">,
  usesStandIns: boolean,
): Promise<void> {
  if (problem.kind === "lowSpace") {
    await goto(resolve("/(app)/settings/storage"));
    return;
  }
  const fixed = await fixFolder(problem.missing, finder);
  noticeIfFailed(notices, fixed, notFixedWords(problem.missing, usesStandIns));
}

export function notFixedWords(
  { folder, problem }: MissingFolder,
  usesStandIns: boolean,
): string {
  const name = shownFolderName(folder, usesStandIns);
  return problem.kind === "needsSignIn"
    ? m.missing_sign_in_failed_title({ name })
    : m.library_rescan_failed({ name });
}

function fixFolder(
  missing: MissingFolder,
  finder: Pick<FolderFinder, "find">,
): Promise<Outcome> {
  switch (missing.problem.kind) {
    case "needsSignIn":
      return commands.signInToLibraryFolder(missing.folder.id);
    case "needsMounting":
      return rescanFolderWithProgress(missing.folder.id, () => undefined);
    default:
      finder.find(missing);
      return Promise.resolve({ status: "ok" });
  }
}
