package app.omnileaf

import android.content.Context
import java.time.Instant
import java.time.ZonedDateTime
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val CRASHED_REPLY = "{\"kind\":\"crashed\"}"

/** Runs every automatic backup the app asks for on one thread of its own, never the main thread. */
private val BACKUP_RUNS: ExecutorService = Executors.newSingleThreadExecutor { run -> Thread(run, "automatic-backup") }

/** Settles for every trigger in the process, so two that end together never tell twice. */
private val SETTLINGS: ExecutorService = Executors.newSingleThreadExecutor { run -> Thread(run, "stopped-backups") }

/** Shared by every trigger in the process, the job and the page among them. */
private val SYNC_AFTER_JOB = SyncAfterJob()

/** The one path every trigger takes: the job, the app being opened and the app being put away. */
internal class BackgroundBackups(
    private val engine: BackupEngine,
    private val schedule: (periodMs: Long) -> Unit,
    private val noteFailure: (Instant) -> Unit,
    private val stopped: StoppedBackups,
    private val log: PrivateLog = APP_LOG,
) {
    /** Backs up on the calling thread when one is due, which the engine decides, or answers null when the engine could not run. */
    fun backUpIfDue(now: ZonedDateTime = ZonedDateTime.now()): Int? =
        guarded(log, { failed(now) }) { engine.backUpIfDue(now) }.also { stopped.settle(now) }

    private fun failed(now: ZonedDateTime) {
        guarded(log, {}) { noteFailure(now.toInstant()) }
    }

    /** Answers a request about the backup folders on the calling thread, or a crash when the engine could not run. */
    fun answer(
        request: String,
        now: ZonedDateTime = ZonedDateTime.now(),
    ): String = guarded(log, {}) { engine.answer(request, now) }.also { stopped.settle(now) } ?: CRASHED_REPLY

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
        val now = ZonedDateTime.now()
        guarded(log, { failed(now) }) { schedule(engine.periodMs()) }
        stopped.settleSoon(now)
    }

    companion object {
        fun of(anyContext: Context): BackgroundBackups {
            val context = anyContext.applicationContext
            val engine = NativeBackupEngine(context)
            return BackgroundBackups(
                engine,
                schedule = { periodMs -> BackupSchedule(SystemBackupJobs(context)).sync(periodMs) },
                noteFailure = { at -> BackupCrashNote(context.noBackupFilesDir).failedAt(at.toEpochMilli()) },
                StoppedBackups(SETTLINGS) { now ->
                    StoppedBackupsNotice(BackupNoticeStore(context), BackupNotifications(context), ::isPageSeen)
                        .settle(engine.failingSince(now), now)
                },
            )
        }
    }
}

/** A library that fails to load or an error the engine leaves pending must not end the app's process, so each entry logs it. */
@Suppress("TooGenericExceptionCaught")
internal inline fun <T> guarded(
    log: PrivateLog,
    failed: () -> Unit,
    event: LogEvent = LogEvent.BACKUP_FAILED,
    step: () -> T,
): T? =
    try {
        step()
    } catch (_: LinkageError) {
        log.error(event, LogReason.UNABLE_TO_PROCESS)
        failed()
        null
    } catch (_: Throwable) {
        log.error(event, LogReason.UNKNOWN)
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
