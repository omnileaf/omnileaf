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

/** Tells the app's screens apart, since the one closing still reports its last steps after the next one shows. */
internal class LockedScreen

/** Every step is one turn, because another app opening a share asks [isLocked] from a thread of its own. */
internal class LockState(
    private val now: () -> Long,
) {
    private var latest: LockedScreen? = null
    private var isLatestShown = false
    private var away: Away? = null
    private var hasStarted = false
    private var isOwnScreenOpening = false

    var isCovered = false
        private set

    /** A phone put down is left like any other, so only a screen that is on earns an own screen its allowance. */
    @Synchronized
    fun left(
        screen: LockedScreen,
        isStillInTheApp: Boolean,
        isScreenOn: Boolean,
    ) {
        if (screen !== latest || !isLatestShown) return
        isLatestShown = false
        if (isStillInTheApp) return
        away = Away(at = now(), isOwnScreenTrip = isOwnScreenOpening && isScreenOn)
        isOwnScreenOpening = false
    }

    /** A closed screen locks the next one whatever the delay, as a fresh start does. */
    @Synchronized
    fun closed(screen: LockedScreen) {
        if (screen !== latest) return
        isLatestShown = false
        away = (away ?: Away(at = now(), isOwnScreenTrip = false)).copy(isClosed = true)
        isOwnScreenOpening = false
    }

    /** Covers a screen that shows beside another one too, since nothing tells who opened it. */
    @Synchronized
    fun returned(
        screen: LockedScreen,
        isOn: Boolean,
        lockAfter: LockAfter,
    ): Boolean {
        val isBesideAnother = isLatestShown && screen !== latest
        val isDue = isBesideAnother || isDue(lockAfter)
        latest = screen
        isLatestShown = true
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

    /** The prompt of a closing screen answers once its activity goes, which says nothing about the screen shown by then. */
    @Synchronized
    fun answered(
        screen: LockedScreen,
        answer: ScreenLockAnswer,
    ): LockOutcome {
        if (screen !== latest) return LockOutcome.STAY_COVERED
        val outcome =
            when (answer) {
                ScreenLockAnswer.CONFIRMED -> LockOutcome.UNCOVER
                ScreenLockAnswer.REFUSED -> LockOutcome.STAY_COVERED
                ScreenLockAnswer.NO_SCREEN_LOCK -> LockOutcome.TURN_OFF
            }
        isCovered = outcome == LockOutcome.STAY_COVERED
        return outcome
    }

    private fun isDue(lockAfter: LockAfter): Boolean = !hasStarted || away?.isClosed == true || isAwayFor(lockAfter)

    private fun isAwayFor(lockAfter: LockAfter): Boolean {
        val trip = away ?: return false
        return (now() - trip.at).milliseconds >= trip.delayFor(lockAfter)
    }

    private data class Away(
        val at: Long,
        val isOwnScreenTrip: Boolean,
        val isClosed: Boolean = false,
    ) {
        fun delayFor(lockAfter: LockAfter): Duration =
            if (isOwnScreenTrip) maxOf(lockAfter.delay, OWN_SCREEN_ALLOWANCE) else lockAfter.delay
    }
}
