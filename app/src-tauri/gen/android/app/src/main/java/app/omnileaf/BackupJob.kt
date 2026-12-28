package app.omnileaf

import android.app.job.JobParameters
import android.app.job.JobService

/** Backs up while the app is closed; a run that finds nothing due or nothing changed writes nothing. */
class BackupJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread({
            val backups = BackgroundBackups.of(this)
            finishing({ backups.backUpInJob() }) {
                jobFinished(params, false)
                backups.jobEnded()
            }
        }, "automatic-backup-job").start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = false
}
