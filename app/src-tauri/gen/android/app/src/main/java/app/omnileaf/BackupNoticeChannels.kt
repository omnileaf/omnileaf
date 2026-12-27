package app.omnileaf

import android.app.NotificationChannel
import android.app.NotificationManager

private const val PROGRESS_CHANNEL = "backup_progress"
private const val RESULTS_CHANNEL = "backup_results"

/** The two ways Android's settings let a person quiet backups, each made once something is first posted to it. */
internal class BackupNoticeChannels(
    private val manager: NotificationManager,
    private val words: BackupNoticeWords,
) {
    fun forProgress(): String = made(PROGRESS_CHANNEL, BackupNoticeWord.PROGRESS_CHANNEL, NotificationManager.IMPORTANCE_LOW)

    fun forResults(): String = made(RESULTS_CHANNEL, BackupNoticeWord.RESULTS_CHANNEL, NotificationManager.IMPORTANCE_DEFAULT)

    fun importanceOfResults(): Int = manager.getNotificationChannel(forResults())?.importance ?: NotificationManager.IMPORTANCE_NONE

    /** Names the channels again once the app's language has changed, leaving one nothing was posted to unmade. */
    fun rename() {
        if (manager.getNotificationChannel(PROGRESS_CHANNEL) != null) forProgress()
        if (manager.getNotificationChannel(RESULTS_CHANNEL) != null) forResults()
    }

    private fun made(
        id: String,
        name: BackupNoticeWord,
        importance: Int,
    ): String {
        manager.createNotificationChannel(NotificationChannel(id, words.of(name), importance))
        return id
    }
}
