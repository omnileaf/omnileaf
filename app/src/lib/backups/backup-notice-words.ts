import { type BackupNoticeWords, commands } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import type { Locale } from "#lib/paraglide/runtime.js";

/** Everything a notification of backup work may say, which Android shows as it is. */
function backupNoticeWords(locale: Locale): BackupNoticeWords {
  const shownIn = [{}, { locale }] as const;
  return {
    progressChannel: m.backups_notice_progress_channel(...shownIn),
    resultsChannel: m.backups_notice_results_channel(...shownIn),
    gettingFile: m.backups_notice_getting_file(...shownIn),
    restoring: m.backups_restoring(...shownIn),
    undoing: m.backups_notice_undoing(...shownIn),
    backingUp: m.backups_backing_up(...shownIn),
    savingCopy: m.backups_notice_saving_copy(...shownIn),
    fileReady: m.backups_notice_file_ready(...shownIn),
    fileUnreadable: m.backups_unreadable(...shownIn),
    restored: m.backups_restored(...shownIn),
    notRestored: m.backups_restore_failed(...shownIn),
    undone: m.backups_restore_undone(...shownIn),
    notUndone: m.backups_notice_not_undone(...shownIn),
    backedUp: m.backups_backed_up(...shownIn),
    notBackedUp: m.backups_backup_failed(...shownIn),
    copySaved: m.backups_notice_copy_saved(...shownIn),
    copyNotSaved: m.backups_copy_failed(...shownIn),
    stopped: m.backups_stopped(...shownIn),
  };
}

/** Hands Android the words in the app's language, which a notification needs while the app is away or closed. */
export async function rememberBackupNoticeWords(
  locale: Locale,
  remember: typeof commands.rememberBackupNoticeWords = commands.rememberBackupNoticeWords,
): Promise<void> {
  const remembered = await remember(backupNoticeWords(locale));
  if (remembered.status === "error") {
    reportError(remembered.error);
  }
}
