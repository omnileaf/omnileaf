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

    /** Backs up on the calling thread when one is due, which the engine decides. */
    fun backUpIfDue(now: ZonedDateTime = ZonedDateTime.now()): Int =
        NativeBackup.backUpIfDue(
            dataFolder,
            TreeBackupHomes(context.contentResolver),
            now.toInstant().toEpochMilli(),
            now.offset.totalSeconds / SECONDS_PER_MINUTE,
            Build.MODEL,
        )

    fun backUpSoon() {
        BACKUP_RUNS.execute { backUpIfDue() }
    }

    fun syncJob() = BackupSchedule(SystemBackupJobs(context)).sync(NativeBackup.periodMs(dataFolder))
}
