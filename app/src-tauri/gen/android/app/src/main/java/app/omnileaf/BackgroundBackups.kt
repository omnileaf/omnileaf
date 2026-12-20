package app.omnileaf

import android.content.Context
import android.os.Build
import java.time.ZonedDateTime
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val SECONDS_PER_MINUTE = 60

/** Runs every automatic backup the app asks for on one thread of its own, never the main thread. */
private val BACKUP_RUNS: ExecutorService = Executors.newSingleThreadExecutor { run -> Thread(run, "automatic-backup") }

/** The one path every trigger takes: the job, the app being opened and the app being put away. */
internal class BackgroundBackups(
    context: Context,
) {
    private val context = context.applicationContext
    private val dataFolder: String = this.context.applicationInfo.dataDir

    /** Backs up on the calling thread when one is due, which the engine decides, or answers null when the engine could not run. */
    fun backUpIfDue(now: ZonedDateTime = ZonedDateTime.now()): Int? =
        guarded(APP_LOG) {
            NativeBackup.backUpIfDue(
                dataFolder,
                TreeBackupHomes(context.contentResolver),
                now.toInstant().toEpochMilli(),
                now.offset.totalSeconds / SECONDS_PER_MINUTE,
                Build.MODEL,
            )
        }

    fun backUpSoon() {
        BACKUP_RUNS.execute { backUpIfDue() }
    }

    fun syncJob() {
        guarded(APP_LOG) { BackupSchedule(SystemBackupJobs(context)).sync(NativeBackup.periodMs(dataFolder)) }
    }
}

/** A library that fails to load or an error the engine leaves pending must not end the app's process, so each entry logs it. */
@Suppress("TooGenericExceptionCaught")
internal inline fun <T> guarded(
    log: PrivateLog,
    step: () -> T,
): T? =
    try {
        step()
    } catch (_: LinkageError) {
        log.error(LogEvent.BACKUP_FAILED, LogReason.UNABLE_TO_PROCESS)
        null
    } catch (_: Throwable) {
        log.error(LogEvent.BACKUP_FAILED, LogReason.UNKNOWN)
        null
    }

/** Calls [finished] however [work] ends, so the job always tells Android it is done. */
internal inline fun finishing(
    work: () -> Unit,
    finished: () -> Unit,
) {
    try {
        work()
    } finally {
        finished()
    }
}
