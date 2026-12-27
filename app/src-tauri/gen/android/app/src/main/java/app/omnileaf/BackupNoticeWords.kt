package app.omnileaf

import android.content.Context
import androidx.annotation.StringRes

/** Everything a notification of backup work can say. */
internal enum class BackupNoticeWord(
    val id: String,
    @field:StringRes val builtIn: Int,
) {
    PROGRESS_CHANNEL("progressChannel", R.string.backup_notice_progress_channel),
    RESULTS_CHANNEL("resultsChannel", R.string.backup_notice_results_channel),
    GETTING_FILE("gettingFile", R.string.backup_notice_getting_file),
    RESTORING("restoring", R.string.backup_notice_restoring),
    UNDOING("undoing", R.string.backup_notice_undoing),
    BACKING_UP("backingUp", R.string.backup_notice_backing_up),
    SAVING_COPY("savingCopy", R.string.backup_notice_saving_copy),
    FILE_READY("fileReady", R.string.backup_notice_file_ready),
    FILE_UNREADABLE("fileUnreadable", R.string.backup_notice_file_unreadable),
    RESTORED("restored", R.string.backup_notice_restored),
    NOT_RESTORED("notRestored", R.string.backup_notice_not_restored),
    UNDONE("undone", R.string.backup_notice_undone),
    NOT_UNDONE("notUndone", R.string.backup_notice_not_undone),
    BACKED_UP("backedUp", R.string.backup_notice_backed_up),
    NOT_BACKED_UP("notBackedUp", R.string.backup_notice_not_backed_up),
    COPY_SAVED("copySaved", R.string.backup_notice_copy_saved),
    COPY_NOT_SAVED("copyNotSaved", R.string.backup_notice_copy_not_saved),
    STOPPED("stopped", R.string.backup_notice_stopped),
}

internal val WorkProgress.title: BackupNoticeWord
    get() =
        when (work) {
            NoticedWork.GETTING_FILE -> BackupNoticeWord.GETTING_FILE
            NoticedWork.RESTORING -> BackupNoticeWord.RESTORING
            NoticedWork.UNDOING -> BackupNoticeWord.UNDOING
            NoticedWork.BACKING_UP -> BackupNoticeWord.BACKING_UP
            NoticedWork.SAVING_COPY -> BackupNoticeWord.SAVING_COPY
        }

internal val WorkResult.title: BackupNoticeWord
    get() =
        when (work) {
            NoticedWork.GETTING_FILE -> if (hasFailed) BackupNoticeWord.FILE_UNREADABLE else BackupNoticeWord.FILE_READY
            NoticedWork.RESTORING -> if (hasFailed) BackupNoticeWord.NOT_RESTORED else BackupNoticeWord.RESTORED
            NoticedWork.UNDOING -> if (hasFailed) BackupNoticeWord.NOT_UNDONE else BackupNoticeWord.UNDONE
            NoticedWork.BACKING_UP -> if (hasFailed) BackupNoticeWord.NOT_BACKED_UP else BackupNoticeWord.BACKED_UP
            NoticedWork.SAVING_COPY -> if (hasFailed) BackupNoticeWord.COPY_NOT_SAVED else BackupNoticeWord.COPY_SAVED
        }

/** The words in the app's own language, which Android's side cannot look up and a job may need while the app is closed. */
internal class BackupNoticeWords(
    private val store: TextStore,
    private val builtIn: (BackupNoticeWord) -> String,
) {
    /** Keeps the words the app handed over, all of them or none, answering whether it did. */
    fun remember(handed: Map<String, String>): Boolean {
        val words = BackupNoticeWord.entries.associate { it.key to handed[it.id].orEmpty() }
        if (words.values.any(String::isBlank)) return false
        store.write(words)
        return true
    }

    fun of(word: BackupNoticeWord): String {
        val remembered = store.snapshot()
        val isComplete = BackupNoticeWord.entries.all { it.key in remembered }
        return remembered[word.key]?.takeIf { isComplete } ?: builtIn(word)
    }

    companion object {
        fun of(context: Context): BackupNoticeWords = BackupNoticeWords(BackupNoticeStore(context)) { context.getString(it.builtIn) }
    }
}

private val BackupNoticeWord.key: String
    get() = "words.$id"
