package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

private const val MINUTE_MS = 60_000L
private const val LOOKS_WHILE_LOCKED = 10_000
private const val LOOKING_LIMIT_MS = 60_000L

class LockStateTest {
    private var clock = 0L
    private val state = LockState { clock }

    @Test
    fun `covers a fresh start while the lock is on`() {
        val covers = state.returned(isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `stays open while the lock is off`() {
        val covers = state.returned(isOn = false, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `stays open after a screen is rebuilt in place`() {
        startedOpen()
        state.left(isStillInTheApp = true, isScreenOn = true)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `stays covered after a screen is rebuilt in place while covered`() {
        state.returned(isOn = true, LockAfter.THIRTY_MINUTES)
        state.left(isStillInTheApp = true, isScreenOn = true)

        val covers = state.returned(isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `covers a quick return when set to lock immediately`() {
        startedOpen()
        leaveFor(1)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `waits out the delay before covering`() {
        startedOpen()
        leaveFor(4 * MINUTE_MS)

        val covers = state.returned(isOn = true, LockAfter.FIVE_MINUTES)

        assertEquals(false, covers)
    }

    @Test
    fun `covers once the time away reaches the delay`() {
        startedOpen()
        leaveFor(5 * MINUTE_MS)

        val covers = state.returned(isOn = true, LockAfter.FIVE_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `stays covered when the app is reopened while covered`() {
        state.returned(isOn = true, LockAfter.ONE_MINUTE)
        state.left(isStillInTheApp = false, isScreenOn = true)

        val covers = state.returned(isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `uncovers once the lock is turned off`() {
        state.returned(isOn = true, LockAfter.ONE_MINUTE)

        val covers = state.returned(isOn = false, LockAfter.ONE_MINUTE)

        assertEquals(false, covers)
    }

    @Test
    fun `stays open on a quick return from a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `locks a long trip through a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(OWN_SCREEN_ALLOWANCE.inWholeMilliseconds)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `stays open on an own trip shorter than a longer chosen delay`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(10 * MINUTE_MS)

        val covers = state.returned(isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(false, covers)
    }

    @Test
    fun `locks after returning from a link opened in the browser`() {
        startedOpen()
        leaveFor(1)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `locks a later leave when the own screen never showed`() {
        startedOpen()
        state.openedOwnScreen()
        state.resumed()
        leaveFor(1)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `locks the next time the app is left some other way`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(1)
        state.returned(isOn = true, LockAfter.IMMEDIATELY)
        leaveFor(1)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `stays covered after a refused check`() {
        state.returned(isOn = true, LockAfter.ONE_MINUTE)

        val outcome = state.answered(ScreenLockAnswer.REFUSED)

        assertEquals(LockOutcome.STAY_COVERED, outcome)
        assertEquals(true, state.isCovered)
    }

    @Test
    fun `uncovers on a confirmed check`() {
        state.returned(isOn = true, LockAfter.ONE_MINUTE)

        val outcome = state.answered(ScreenLockAnswer.CONFIRMED)

        assertEquals(LockOutcome.UNCOVER, outcome)
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `turns the lock off and uncovers when the phone has no screen lock`() {
        state.returned(isOn = true, LockAfter.ONE_MINUTE)

        val outcome = state.answered(ScreenLockAnswer.NO_SCREEN_LOCK)

        assertEquals(LockOutcome.TURN_OFF, outcome)
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `is locked from the moment each delay runs out while the app is away`() {
        startedOpen()
        state.left(isStillInTheApp = false, isScreenOn = true)
        val lockedAt =
            LockAfter.entries.map { lockAfter ->
                val delay = lockAfter.delay.inWholeMilliseconds
                clock = delay - 1
                val before = state.isLocked(isOn = true, lockAfter)
                clock = delay
                before to state.isLocked(isOn = true, lockAfter)
            }

        assertEquals(LockAfter.entries.map { false to true }, lockedAt)
    }

    @Test
    fun `is never locked while the lock is off`() {
        startedOpen()
        leaveFor(60 * MINUTE_MS)

        assertEquals(false, state.isLocked(isOn = false, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `is not locked on a trip through a screen Omnileaf opened itself until its allowance runs out`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(OWN_SCREEN_ALLOWANCE.inWholeMilliseconds - 1)
        val within = state.isLocked(isOn = true, LockAfter.IMMEDIATELY)
        clock += 1

        assertEquals(listOf(false, true), listOf(within, state.isLocked(isOn = true, LockAfter.IMMEDIATELY)))
    }

    @Test
    fun `gives a screen Omnileaf opened itself no allowance once the phone is put down`() {
        startedOpen()
        state.openedOwnScreen()
        state.left(isStillInTheApp = false, isScreenOn = false)
        val whileOff = state.isLocked(isOn = true, LockAfter.IMMEDIATELY)

        val covers = state.returned(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(listOf(true, true), listOf(whileOff, covers))
    }

    @Test
    fun `waits out the chosen delay after the phone is put down over a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        state.left(isStillInTheApp = false, isScreenOn = false)
        clock += MINUTE_MS - 1

        val covers = state.returned(isOn = true, LockAfter.ONE_MINUTE)

        assertEquals(false, covers)
    }

    @Test(timeout = LOOKING_LIMIT_MS)
    fun `never looks open to another thread between falling due and being unlocked`() {
        val phase = AtomicInteger()
        val looks = AtomicInteger()
        val timesOpen = AtomicInteger()
        startedOpen()
        val looker =
            thread {
                while (phase.get() >= 0) {
                    val before = phase.get()
                    val isLocked = state.isLocked(isOn = true, LockAfter.IMMEDIATELY)
                    if (before % 2 == 1 && phase.get() == before) {
                        looks.incrementAndGet()
                        if (!isLocked) timesOpen.incrementAndGet()
                    }
                }
            }

        while (looks.get() < LOOKS_WHILE_LOCKED) {
            state.left(isStillInTheApp = false, isScreenOn = true)
            phase.incrementAndGet()
            state.returned(isOn = true, LockAfter.IMMEDIATELY)
            phase.incrementAndGet()
            state.answered(ScreenLockAnswer.CONFIRMED)
        }
        phase.set(-1)
        looker.join()

        assertEquals(0, timesOpen.get())
    }

    @Test
    fun `is locked while covered and open again once unlocked`() {
        state.returned(isOn = true, LockAfter.THIRTY_MINUTES)
        val covered = state.isLocked(isOn = true, LockAfter.THIRTY_MINUTES)
        state.answered(ScreenLockAnswer.CONFIRMED)

        assertEquals(listOf(true, false), listOf(covered, state.isLocked(isOn = true, LockAfter.THIRTY_MINUTES)))
    }

    /** Another app can open a share's link in a process that shows no screen, and Android may have ended the one that did. */
    @Test
    fun `is not locked in a process the app was never opened in`() {
        assertEquals(false, state.isLocked(isOn = true, LockAfter.IMMEDIATELY))
    }

    private fun startedOpen() {
        state.returned(isOn = false, LockAfter.ONE_MINUTE)
    }

    private fun leaveFor(ms: Long) {
        state.left(isStillInTheApp = false, isScreenOn = true)
        clock += ms
    }
}
