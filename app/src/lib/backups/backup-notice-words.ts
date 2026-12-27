import { type BackupNoticeWords, commands } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

/** Everything a notification of backup work may say, which Android shows as it is. */
export function backupNoticeWords(): BackupNoticeWords {
  return {
    progressChannel: m.backups_notice_progress_channel(),
    resultsChannel: m.backups_notice_results_channel(),
    gettingFile: m.backups_notice_getting_file(),
    restoring: m.backups_restoring(),
    undoing: m.backups_notice_undoing(),
    backingUp: m.backups_backing_up(),
    savingCopy: m.backups_notice_saving_copy(),
    fileReady: m.backups_notice_file_ready(),
    fileUnreadable: m.backups_unreadable(),
    restored: m.backups_restored(),
    notRestored: m.backups_restore_failed(),
    undone: m.backups_restore_undone(),
    notUndone: m.backups_notice_not_undone(),
    backedUp: m.backups_backed_up(),
    notBackedUp: m.backups_backup_failed(),
    copySaved: m.backups_notice_copy_saved(),
    copyNotSaved: m.backups_copy_failed(),
    stopped: m.backups_stopped(),
  };
}

/** Hands Android the words in the app's language, which a notification needs while the app is away or closed. */
export async function rememberBackupNoticeWords(
  remember: typeof commands.rememberBackupNoticeWords = commands.rememberBackupNoticeWords,
): Promise<void> {
  const remembered = await remember(backupNoticeWords());
  if (remembered.status === "error") {
    reportError(remembered.error);
  }
}
