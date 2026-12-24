package app.omnileaf

import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

internal val OWN_SCREEN_ALLOWANCE = 5.minutes

internal enum class LockOutcome {
    STAY_COVERED,
    UNCOVER,
    TURN_OFF,
}

/** Every step is one turn, because another app opening a share asks [isLocked] from a thread of its own. */
internal class LockState(
    private val now: () -> Long,
) {
    private var away: Away? = null
    private var hasStarted = false
    private var isOwnScreenOpening = false

    var isCovered = false
        private set

    /** A phone put down is left like any other, so only a screen that is on earns an own screen its allowance. */
    @Synchronized
    fun left(
        isStillInTheApp: Boolean,
        isScreenOn: Boolean,
    ) {
        if (isStillInTheApp) return
        away = Away(at = now(), isOwnScreenTrip = isOwnScreenOpening && isScreenOn)
        isOwnScreenOpening = false
    }

    @Synchronized
    fun returned(
        isOn: Boolean,
        lockAfter: LockAfter,
    ): Boolean {
        val isDue = isDue(lockAfter)
        away = null
        hasStarted = true
        isCovered = isOn && (isCovered || isDue)
        return isCovered
    }

    /** Whether the app is locked, counting from when its delay ran out rather than from when it is next opened. */
    @Synchronized
    fun isLocked(
        isOn: Boolean,
        lockAfter: LockAfter,
    ): Boolean = isOn && (isCovered || isAwayFor(lockAfter))

    fun openedOwnScreen() {
        isOwnScreenOpening = true
    }

    fun resumed() {
        isOwnScreenOpening = false
    }

    @Synchronized
    fun answered(answer: ScreenLockAnswer): LockOutcome {
        val outcome =
            when (answer) {
                ScreenLockAnswer.CONFIRMED -> LockOutcome.UNCOVER
                ScreenLockAnswer.REFUSED -> LockOutcome.STAY_COVERED
                ScreenLockAnswer.NO_SCREEN_LOCK -> LockOutcome.TURN_OFF
            }
        isCovered = outcome == LockOutcome.STAY_COVERED
        return outcome
    }

    private fun isDue(lockAfter: LockAfter): Boolean = !hasStarted || isAwayFor(lockAfter)

    private fun isAwayFor(lockAfter: LockAfter): Boolean {
        val trip = away ?: return false
        return (now() - trip.at).milliseconds >= trip.delayFor(lockAfter)
    }

    private data class Away(
        val at: Long,
        val isOwnScreenTrip: Boolean,
    ) {
        fun delayFor(lockAfter: LockAfter): Duration =
            if (isOwnScreenTrip) maxOf(lockAfter.delay, OWN_SCREEN_ALLOWANCE) else lockAfter.delay
    }
}
