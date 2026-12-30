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
    private var hasScreenGoneOff = false
    private var hasSharedWithAnApp = false
    private var endingTrip: Away? = null
    private val lastTrip = LastTrip(now)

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
        away = Away(at = now(), isOwnScreenTrip = isOwnScreenOpening && isScreenOn && !hasScreenGoneOff)
        isOwnScreenOpening = false
    }

    /**
     * Whoever lights the phone again may not be who put it down, so an own screen gets only the chosen delay from here.
     * News that may be late counts from when the app was left, and answers true when it covers a screen that is back already.
     */
    @Synchronized
    fun screenWentOff(
        isMaybeLate: Boolean,
        isOn: Boolean,
        lockAfter: LockAfter,
    ): Boolean {
        hasScreenGoneOff = true
        away = away?.let { it.copy(screenOffAt = it.screenOffAt ?: if (isMaybeLate) it.at else now()) }
        val isBack = away == null && !isCovered
        val covers = isMaybeLate && isOn && isBack && lastTrip.hasJustLasted(lockAfter)
        if (covers) lastTrip.forget()
        isCovered = isCovered || covers
        return covers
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
        val hasBeenAway = away?.let { it.isClosed || it.isOver(lockAfter, now()) } == true
        val isDue = isBesideAnother || !hasStarted || hasBeenAway
        latest = screen
        isLatestShown = true
        endingTrip = away?.takeIf { it.isOwnScreenTrip }
        away = null
        hasStarted = true
        isCovered = isOn && (isCovered || isDue)
        lastTrip.ended(startedAt = endingTrip?.takeUnless { isCovered }?.at)
        return isCovered
    }

    /** Whether the app is locked, counting from when its delay ran out rather than from when it is next opened. */
    @Synchronized
    fun isLocked(
        isOn: Boolean,
        lockAfter: LockAfter,
    ): Boolean = isOn && (isCovered || away?.isOver(lockAfter, now()) == true)

    fun openedOwnScreen() {
        isOwnScreenOpening = true
        hasScreenGoneOff = false
        hasSharedWithAnApp = false
    }

    /** An app chosen to share with keeps the trip going, since locking the page would take the picture back from it. */
    fun sharedWithAnApp() {
        hasSharedWithAnApp = true
    }

    /** Comes before [returned] for a new screen, after it for a kept one, and without it when Android has yet to say the app was left. */
    @Synchronized
    fun openedAnew(
        isOn: Boolean,
        lockAfter: LockAfter,
    ): Boolean {
        if (hasSharedWithAnApp) return false
        away = away?.copy(isOwnScreenTrip = false)
        val isDueUnseen = isOwnScreenOpening && lockAfter == LockAfter.IMMEDIATELY
        val covers = isOn && !isCovered && (isDueUnseen || endingTrip?.hasLasted(lockAfter.delay, now()) == true)
        isCovered = isCovered || covers
        return covers
    }

    fun resumed() {
        isOwnScreenOpening = false
        endingTrip = null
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

    private data class Away(
        val at: Long,
        val isOwnScreenTrip: Boolean,
        val isClosed: Boolean = false,
        val screenOffAt: Long? = null,
    ) {
        fun isOver(
            lockAfter: LockAfter,
            now: Long,
        ): Boolean {
            val allowance = if (isOwnScreenTrip) maxOf(lockAfter.delay, OWN_SCREEN_ALLOWANCE) else lockAfter.delay
            val hasBeenDown = screenOffAt?.let { (now - it).milliseconds >= lockAfter.delay } == true
            return hasBeenDown || hasLasted(allowance, now)
        }

        fun hasLasted(
            delay: Duration,
            now: Long,
        ): Boolean = (now - at).milliseconds >= delay
    }
}
