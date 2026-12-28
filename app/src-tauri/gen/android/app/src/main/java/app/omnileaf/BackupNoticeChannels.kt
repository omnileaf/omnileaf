package app.omnileaf

import android.app.NotificationChannel
import android.app.NotificationManager

private const val PROGRESS_CHANNEL = "backup_progress"
private const val RESULTS_CHANNEL = "backup_results"
private const val NEW_RESULTS_IMPORTANCE = NotificationManager.IMPORTANCE_DEFAULT

/** The channels Android holds for the app, by their ids. */
internal interface NoticeChannels {
    /** How loud the person lets a channel be, or null while it was never made. */
    fun importanceOf(id: String): Int?

    fun make(
        id: String,
        name: String,
        importance: Int,
    )
}

/** The two ways Android's settings let a person quiet backups, each made once something is first posted to it. */
internal class BackupNoticeChannels(
    private val channels: NoticeChannels,
    private val words: BackupNoticeWords,
) {
    fun forProgress(): String = made(PROGRESS_CHANNEL, BackupNoticeWord.PROGRESS_CHANNEL, NotificationManager.IMPORTANCE_LOW)

    fun forResults(): String = made(RESULTS_CHANNEL, BackupNoticeWord.RESULTS_CHANNEL, NEW_RESULTS_IMPORTANCE)

    fun importanceOfResults(): Int = channels.importanceOf(RESULTS_CHANNEL) ?: NEW_RESULTS_IMPORTANCE

    /** Names the channels again once the app's language has changed, leaving one nothing was posted to unmade. */
    fun rename() {
        if (channels.importanceOf(PROGRESS_CHANNEL) != null) forProgress()
        if (channels.importanceOf(RESULTS_CHANNEL) != null) forResults()
    }

    private fun made(
        id: String,
        name: BackupNoticeWord,
        importance: Int,
    ): String {
        channels.make(id, words.of(name), importance)
        return id
    }
}

internal class SystemNoticeChannels(
    private val manager: NotificationManager,
) : NoticeChannels {
    override fun importanceOf(id: String): Int? = manager.getNotificationChannel(id)?.importance

    override fun make(
        id: String,
        name: String,
        importance: Int,
    ) = manager.createNotificationChannel(NotificationChannel(id, name, importance))
}
