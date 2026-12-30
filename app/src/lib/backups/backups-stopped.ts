import { commands } from "#lib/ipc/bindings.ts";
import { readFolderList } from "#lib/library/library-folders.svelte.ts";
import { m } from "#lib/paraglide/messages.js";
import type { BackupsStopped } from "#lib/problems/needs-attention.svelte.ts";

import { backupsAttention, backupsPlace } from "./backup-words.ts";

/** Reads whether backups have stopped long enough to need attention, which only a window with backups asks. */
export async function readBackupsStopped(
  asks: boolean,
  now: () => number = Date.now,
): Promise<BackupsStopped | undefined> {
  if (!asks) {
    return undefined;
  }
  const status = await commands.automaticBackups();
  if (status.status === "error") {
    return undefined;
  }
  const attention = backupsAttention(status.data, now());
  if (attention === undefined) {
    return undefined;
  }
  const folders = await readFolderList(commands.libraryFolders);
  const home =
    folders.kind === "loaded" && folders.home !== undefined
      ? folders.home.name
      : m.app_name();
  return { attention, place: backupsPlace(status.data, home) };
}
