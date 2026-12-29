package app.omnileaf

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context

internal const val BACKUP_PROGRESS_ID = 7201
private const val RESULT_ID = 7202
private const val PENDING_FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

internal interface ResultNotices {
    fun post(result: WorkResult)

    fun withdraw(result: WorkResult)
}

/** What Android shows of backup work: fixed words and a bar, the same on a lock screen as anywhere. */
internal class BackupNotifications(
    private val context: Context,
) : ResultNotices,
    StoppedNotices {
    private val manager: NotificationManager =
        requireNotNull(context.getSystemService(NotificationManager::class.java)) { "look up the NotificationManager system service" }
    private val words = BackupNoticeWords.of(context)
    val channels = BackupNoticeChannels(SystemNoticeChannels(manager), words)

    fun of(progress: WorkProgress): Notification =
        saying(progress.title, channels.forProgress())
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setProgress(FULL_BAR, progress.bar ?: 0, progress.bar == null)
            .build()

    fun show(progress: WorkProgress) = manager.notify(BACKUP_PROGRESS_ID, of(progress))

    fun withdrawProgress() = manager.cancel(BACKUP_PROGRESS_ID)

    override fun post(result: WorkResult) = postResult(result.title)

    override fun withdraw(result: WorkResult) = manager.cancel(result.title.id, RESULT_ID)

    override fun canShow(): Boolean = canShowNotices(manager.areNotificationsEnabled(), channels.importanceOfResults())

    override fun postStopped() = postResult(BackupNoticeWord.STOPPED)

    override fun withdrawStopped() = manager.cancel(BackupNoticeWord.STOPPED.id, RESULT_ID)

    private fun postResult(title: BackupNoticeWord) =
        manager.notify(
            title.id,
            RESULT_ID,
            saying(title, channels.forResults()).setShowWhen(true).setAutoCancel(true).build(),
        )

    private fun saying(
        title: BackupNoticeWord,
        channel: String,
    ): Notification.Builder =
        Notification
            .Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification_backup)
            .setContentTitle(words.of(title))
            .setContentIntent(opening(context))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
}

/** Opens the app as its icon does, behind App lock like any other way in. */
private fun opening(context: Context): PendingIntent {
    val launch =
        requireNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName)) { "find the launch activity" }
    return PendingIntent.getActivity(context, 0, launch, PENDING_FLAGS)
}
