package app.omnileaf

import java.time.Instant
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import java.util.concurrent.Executor
import java.util.concurrent.FutureTask

private const val TOLD = "stoppedTold"

/** As many days as pass before the app itself says automatic backups stopped. */
private const val DAYS_BEFORE_TELLING = 3L

internal interface StoppedNotices {
    fun canShow(): Boolean

    fun postStopped()

    fun withdrawStopped()
}

/** The one notification an automatic backup may cause: once they have failed for three days, until one succeeds. */
internal class StoppedBackupsNotice(
    private val store: TextStore,
    private val notices: StoppedNotices,
    private val isInFront: () -> Boolean,
) {
    /** Settles the notification by when backups began to fail, or by none while they succeed or are off. */
    fun settle(
        failingSince: Instant?,
        now: ZonedDateTime,
    ) {
        val hasTold = store.snapshot()[TOLD].toBoolean()
        val isStopped = failingSince != null && hasLasted(failingSince, now)
        when {
            hasTold && !isStopped -> {
                notices.withdrawStopped()
                store.write(mapOf(TOLD to null))
            }

            isStopped && !hasTold && !isInFront() && notices.canShow() -> {
                notices.postStopped()
                store.write(mapOf(TOLD to true.toString()))
            }
        }
    }

    private fun hasLasted(
        failingSince: Instant,
        now: ZonedDateTime,
    ): Boolean = ChronoUnit.DAYS.between(failingSince.atZone(now.zone).toLocalDate(), now.toLocalDate()) >= DAYS_BEFORE_TELLING
}

/** Settles whether backups have stopped after a run, a request or a change of settings, one after another on [settlings]. */
internal class StoppedBackups(
    private val settlings: Executor,
    private val log: PrivateLog = APP_LOG,
    private val settleBy: (ZonedDateTime) -> Unit,
) {
    /** Returns once it is settled, since Android may end a job's process as soon as the job is done. */
    fun settle(now: ZonedDateTime) {
        FutureTask({ settleGuarded(now) }, Unit).also(settlings::execute).get()
    }

    /** Leaves the calling thread alone, which may be the main one. */
    fun settleSoon(now: ZonedDateTime) = settlings.execute { settleGuarded(now) }

    private fun settleGuarded(now: ZonedDateTime) {
        guarded(log, {}, LogEvent.STOPPED_BACKUPS_NOT_SETTLED) { settleBy(now) }
    }
}
