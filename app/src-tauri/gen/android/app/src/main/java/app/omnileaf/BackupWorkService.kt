package app.omnileaf

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager

private const val WAKE_LOCK = "omnileaf:backup-work"

/** Keeps Android from freezing or ending the app while backup work it began goes on; it does none of the work itself. */
class BackupWorkService : Service() {
    private val watch by lazy { BackupWorkWatch.of(this) }
    private val notifications by lazy { BackupNotifications(applicationContext) }
    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int,
    ): Int {
        val progress = watch.keeper.progress
        when {
            progress == null -> stopSelf()
            comesInFront(progress) -> stayAwake()
            else -> watch.keeper.refused()
        }
        return START_NOT_STICKY
    }

    /** Android ends an app that goes on for more than a few seconds after this. */
    override fun onTimeout(
        startId: Int,
        fgsType: Int,
    ) {
        watch.keeper.timedOut()
        stopSelf()
    }

    override fun onDestroy() {
        awake?.takeIf { it.isHeld }?.release()
        awake = null
        notifications.withdrawProgress()
        super.onDestroy()
    }

    private fun comesInFront(progress: WorkProgress): Boolean =
        unlessRefused(APP_LOG) {
            startForeground(BACKUP_PROGRESS_ID, notifications.of(progress), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        }

    /** The lock ends by itself after the longest the service may last, so nothing can leave the phone awake. */
    private fun stayAwake() {
        if (awake != null) return
        val power = getSystemService(PowerManager::class.java) ?: return
        awake =
            power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK).apply {
                setReferenceCounted(false)
                acquire(LONGEST_KEPT.toMillis())
            }
    }
}

/** The service as the keeper asks for it, by the app's own context, which outlives every screen. */
internal class SystemKeepingService(
    private val context: Context,
    private val notifications: BackupNotifications,
) : KeepingService {
    private val service = Intent(context, BackupWorkService::class.java)

    override fun start(): Boolean = unlessRefused(APP_LOG) { context.startService(service) }

    override fun show(progress: WorkProgress) = notifications.show(progress)

    override fun stop() {
        context.stopService(service)
    }
}

/** Android refuses a service asked for once the app has been away a while, or one the phone's maker restricts, with either of these. */
internal inline fun unlessRefused(
    log: PrivateLog,
    ask: () -> Unit,
): Boolean =
    try {
        ask()
        true
    } catch (_: IllegalStateException) {
        log.warn(LogEvent.BACKUP_NOT_KEPT_GOING, LogReason.REFUSED)
        false
    } catch (_: SecurityException) {
        log.warn(LogEvent.BACKUP_NOT_KEPT_GOING, LogReason.UNABLE_TO_PROCESS)
        false
    }
