package app.omnileaf

import android.content.Context
import android.os.Handler
import android.os.Looper

/** Follows the app's backup work for as long as the process lives, whichever screens come and go. */
internal class BackupWorkWatch private constructor(
    context: Context,
) {
    private val main = Handler(Looper.getMainLooper())
    private val notifications = BackupNotifications(context)
    val keeper =
        BackupWorkKeeper(
            delays = HandlerDelays(main),
            service = SystemKeepingService(context, notifications),
            notices = notifications,
            isInFront = ::isPageSeen,
        )

    init {
        notifications.withdraw(NOTHING_WAITS)
        guarded(APP_LOG, {}, LogEvent.BACKUP_WORK_NOT_FOLLOWED) { NativeBackup.followWork(this) }
    }

    /** The engine side finds this by its name and calls it on a thread of its own, which needs no screen. */
    fun told(
        running: Int,
        bar: Int,
        results: IntArray,
    ) {
        main.post { keeper.tell(BackupWorkTold.of(running, bar, results)) }
    }

    companion object {
        /** A backup that was fetched is gone with the process that fetched it. */
        private val NOTHING_WAITS = WorkResult(NoticedWork.GETTING_FILE, hasFailed = false)
        private var watching: BackupWorkWatch? = null

        /** The process's one watch, asked for on the main thread alone. */
        fun of(context: Context): BackupWorkWatch = watching ?: BackupWorkWatch(context.applicationContext).also { watching = it }
    }
}

private class HandlerDelays(
    private val handler: Handler,
) : Delays {
    override fun start(
        waitMs: Long,
        action: () -> Unit,
    ): () -> Unit {
        val run = Runnable(action)
        handler.postDelayed(run, waitMs)
        return { handler.removeCallbacks(run) }
    }
}
