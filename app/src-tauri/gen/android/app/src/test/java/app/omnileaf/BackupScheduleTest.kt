package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private const val DAY_MS = 86_400_000L
private const val WEEK_MS = 7 * DAY_MS

private class FakeBackupJobs : BackupJobs {
    var timing: BackupJobTiming? = null
        private set
    var schedules = 0
        private set

    override fun scheduled(): BackupJobTiming? = timing

    override fun schedule(timing: BackupJobTiming) {
        this.timing = timing
        schedules += 1
    }

    override fun cancel() {
        timing = null
    }
}

class BackupScheduleTest {
    private val jobs = FakeBackupJobs()
    private val schedule = BackupSchedule(jobs)

    @Test
    fun `schedules the job with the last eighth of each period as its window`() {
        schedule.sync(DAY_MS)

        assertEquals(BackupJobTiming(DAY_MS, DAY_MS / 8), jobs.timing)
    }

    @Test
    fun `leaves a job already scheduled with the same timing alone so its period does not start over`() {
        schedule.sync(DAY_MS)
        schedule.sync(DAY_MS)
        schedule.sync(DAY_MS)

        assertEquals(1, jobs.schedules)
    }

    @Test
    fun `schedules the job again once the interval changes`() {
        schedule.sync(DAY_MS)
        schedule.sync(WEEK_MS)

        assertEquals(2 to BackupJobTiming(WEEK_MS, WEEK_MS / 8), jobs.schedules to jobs.timing)
    }

    @Test
    fun `schedules a job Android deleted on a force stop again`() {
        schedule.sync(DAY_MS)
        jobs.cancel()

        schedule.sync(DAY_MS)

        assertEquals(2 to BackupJobTiming(DAY_MS, DAY_MS / 8), jobs.schedules to jobs.timing)
    }

    @Test
    fun `cancels the job once automatic backups are off`() {
        schedule.sync(DAY_MS)

        schedule.sync(0)

        assertEquals(null, jobs.timing)
    }

    @Test
    fun `leaves a running job alone and matches the last change once it has ended`() {
        val afterJob = SyncAfterJob()
        schedule.sync(DAY_MS)
        afterJob.jobBegan()

        afterJob.sync { schedule.sync(0) }
        val whileRunning = jobs.timing
        afterJob.jobEnded { schedule.sync(WEEK_MS) }

        assertEquals(BackupJobTiming(DAY_MS, DAY_MS / 8), whileRunning)
        assertEquals(BackupJobTiming(WEEK_MS, WEEK_MS / 8), jobs.timing)
    }

    @Test
    fun `a job no one changed ends without its schedule being touched, and the next change counts at once`() {
        val afterJob = SyncAfterJob()
        schedule.sync(DAY_MS)
        afterJob.jobBegan()

        afterJob.jobEnded { schedule.sync(WEEK_MS) }
        val onceEnded = jobs.schedules
        afterJob.sync { schedule.sync(WEEK_MS) }

        assertEquals(1 to 2, onceEnded to jobs.schedules)
    }
}
