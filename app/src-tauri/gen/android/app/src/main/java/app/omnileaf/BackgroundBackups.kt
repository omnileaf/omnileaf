package app.omnileaf

import android.content.Context
import android.os.Build
import org.json.JSONObject
import java.time.Instant
import java.time.ZonedDateTime
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val SECONDS_PER_MINUTE = 60
private const val CRASHED_REPLY = "{\"kind\":\"crashed\"}"

/** Runs every automatic backup the app asks for on one thread of its own, never the main thread. */
private val BACKUP_RUNS: ExecutorService = Executors.newSingleThreadExecutor { run -> Thread(run, "automatic-backup") }

/** Shared by every trigger in the process, the job and the page among them. */
private val SYNC_AFTER_JOB = SyncAfterJob()

/** The one path every trigger takes: the job, the app being opened and the app being put away. */
internal class BackgroundBackups(
    context: Context,
) {
    private val context = context.applicationContext
    private val dataFolder: String = this.context.applicationInfo.dataDir

    /** Backs up on the calling thread when one is due, which the engine decides, or answers null when the engine could not run. */
    fun backUpIfDue(now: ZonedDateTime = ZonedDateTime.now()): Int? =
        guarded(APP_LOG, { noteFailure(now) }) {
            NativeBackup.backUpIfDue(
                dataFolder,
                TreeBackupHomes(context),
                now.toInstant().toEpochMilli(),
                now.offset.totalSeconds / SECONDS_PER_MINUTE,
                Build.MODEL,
            )
        }.also { settleStopped(now) }

    /** Says that backups stopped, or takes that back, by how they stand after a run, a request or a change of settings. */
    private fun settleStopped(now: ZonedDateTime) {
        guarded(APP_LOG, {}) {
            val failingSince = NativeBackup.failingSinceMs(dataFolder, now.toInstant().toEpochMilli())
            StoppedBackupsNotice(BackupNoticeStore(context), BackupNotifications(context), ::isPageSeen)
                .settle(failingSince.takeIf { it >= 0 }?.let(Instant::ofEpochMilli), now)
        }
    }

    private fun noteFailure(now: ZonedDateTime) {
        guarded(APP_LOG, {}) { BackupCrashNote(context.noBackupFilesDir).failedAt(now.toInstant().toEpochMilli()) }
    }

    /** Answers a request about the backup folders on the calling thread, or a crash when the engine could not run. */
    fun answer(
        request: String,
        now: ZonedDateTime = ZonedDateTime.now(),
    ): String =
        guarded(APP_LOG, {}) {
            val asked =
                JSONObject()
                    .put("madeAtMs", now.toInstant().toEpochMilli())
                    .put("utcOffsetMinutes", now.offset.totalSeconds / SECONDS_PER_MINUTE)
                    .put("device", Build.MODEL)
                    .put("request", JSONObject(request))
            NativeBackup.answer(dataFolder, TreeBackupHomes(context), asked.toString())
        }.also { settleStopped(now) } ?: CRASHED_REPLY

    fun backUpSoon() {
        BACKUP_RUNS.execute { backUpIfDue() }
    }

    /** Backs up as the job does, leaving the job's schedule alone until [jobEnded]. */
    fun backUpInJob() {
        SYNC_AFTER_JOB.jobBegan()
        backUpIfDue()
    }

    fun jobEnded() = SYNC_AFTER_JOB.jobEnded(::syncNow)

    fun syncJob() = SYNC_AFTER_JOB.sync(::syncNow)

    private fun syncNow() {
        guarded(APP_LOG, { noteFailure(ZonedDateTime.now()) }) {
            BackupSchedule(SystemBackupJobs(context)).sync(NativeBackup.periodMs(dataFolder))
        }
        settleStopped(ZonedDateTime.now())
    }
}

/** A library that fails to load or an error the engine leaves pending must not end the app's process, so each entry logs it. */
@Suppress("TooGenericExceptionCaught")
internal inline fun <T> guarded(
    log: PrivateLog,
    failed: () -> Unit,
    step: () -> T,
): T? =
    try {
        step()
    } catch (_: LinkageError) {
        log.error(LogEvent.BACKUP_FAILED, LogReason.UNABLE_TO_PROCESS)
        failed()
        null
    } catch (_: Throwable) {
        log.error(LogEvent.BACKUP_FAILED, LogReason.UNKNOWN)
        failed()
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
