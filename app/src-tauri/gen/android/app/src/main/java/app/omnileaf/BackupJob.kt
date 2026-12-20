package app.omnileaf

import android.app.job.JobParameters
import android.app.job.JobService

/** Backs up while the app is closed; a run that finds nothing due or nothing changed writes nothing. */
class BackupJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread({
            finishing({ BackgroundBackups(this).backUpIfDue() }) { jobFinished(params, false) }
        }, "automatic-backup-job").start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = false
}
