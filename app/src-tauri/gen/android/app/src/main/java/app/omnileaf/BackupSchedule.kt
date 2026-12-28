package app.omnileaf

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context

private const val BACKUP_JOB_ID = 7002

/** Android may run a periodic job in the last part of each period, an eighth of it here, which the engine counts as due too. */
private const val FLEX_SHARE = 8L

internal data class BackupJobTiming(
    val periodMs: Long,
    val flexMs: Long,
)

internal interface BackupJobs {
    /** The timing of the job as it is scheduled now, or null when none is scheduled with the conditions this build sets. */
    fun scheduled(): BackupJobTiming?

    fun schedule(timing: BackupJobTiming)

    fun cancel()
}

/** Scheduling a job again starts its period over, so a job already scheduled with the same timing is left alone. */
internal class BackupSchedule(
    private val jobs: BackupJobs,
) {
    fun sync(periodMs: Long) {
        if (periodMs <= 0) {
            jobs.cancel()
            return
        }
        val wanted = BackupJobTiming(periodMs, periodMs / FLEX_SHARE)
        if (jobs.scheduled() != wanted) jobs.schedule(wanted)
    }
}

internal class SystemBackupJobs(
    private val context: Context,
) : BackupJobs {
    private val scheduler: JobScheduler =
        requireNotNull(context.getSystemService(JobScheduler::class.java)) { "look up the JobScheduler system service" }

    override fun scheduled(): BackupJobTiming? =
        scheduler
            .getPendingJob(BACKUP_JOB_ID)
            ?.takeIf { it.isPersisted && it.isRequireBatteryNotLow && it.isRequireStorageNotLow }
            ?.let { BackupJobTiming(it.intervalMillis, it.flexMillis) }

    override fun schedule(timing: BackupJobTiming) {
        val job =
            JobInfo
                .Builder(BACKUP_JOB_ID, ComponentName(context, BackupJob::class.java))
                .setPeriodic(timing.periodMs, timing.flexMs)
                .setRequiresBatteryNotLow(true)
                .setRequiresStorageNotLow(true)
                .setPersisted(true)
                .build()
        if (scheduler.schedule(job) != JobScheduler.RESULT_SUCCESS) APP_LOG.warn(LogEvent.BACKUP_JOB_NOT_SCHEDULED, LogReason.REFUSED)
    }

    override fun cancel() = scheduler.cancel(BACKUP_JOB_ID)
}

/** Android stops a running job that is scheduled again or cancelled, so a sync asked for while the job runs waits until it has ended. */
internal class SyncAfterJob {
    private var isJobRunning = false
    private var isOwed = false

    @Synchronized
    fun sync(step: () -> Unit) {
        if (isJobRunning) {
            isOwed = true
        } else {
            step()
        }
    }

    @Synchronized
    fun jobBegan() {
        isJobRunning = true
    }

    @Synchronized
    fun jobEnded(step: () -> Unit) {
        isJobRunning = false
        if (isOwed) {
            isOwed = false
            step()
        }
    }
}
