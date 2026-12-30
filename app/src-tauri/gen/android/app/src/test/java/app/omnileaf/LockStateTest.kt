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
    private val screen = LockedScreen()
    private val nextScreen = LockedScreen()

    @Test
    fun `covers a fresh start while the lock is on`() {
        val covers = state.returned(screen, isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `stays open while the lock is off`() {
        val covers = state.returned(screen, isOn = false, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `stays open after a screen is rebuilt in place`() {
        startedOpen()
        state.left(screen, isStillInTheApp = true, isScreenOn = true)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `stays covered after a screen is rebuilt in place while covered`() {
        state.returned(screen, isOn = true, LockAfter.THIRTY_MINUTES)
        state.left(screen, isStillInTheApp = true, isScreenOn = true)

        val covers = state.returned(screen, isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `covers a quick return when set to lock immediately`() {
        startedOpen()
        leaveFor(1)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `waits out the delay before covering`() {
        startedOpen()
        leaveFor(4 * MINUTE_MS)

        val covers = state.returned(screen, isOn = true, LockAfter.FIVE_MINUTES)

        assertEquals(false, covers)
    }

    @Test
    fun `covers once the time away reaches the delay`() {
        startedOpen()
        leaveFor(5 * MINUTE_MS)

        val covers = state.returned(screen, isOn = true, LockAfter.FIVE_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `stays covered when the app is reopened while covered`() {
        state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)
        state.left(screen, isStillInTheApp = false, isScreenOn = true)

        val covers = state.returned(screen, isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `uncovers once the lock is turned off`() {
        state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)

        val covers = state.returned(screen, isOn = false, LockAfter.ONE_MINUTE)

        assertEquals(false, covers)
    }

    @Test
    fun `stays open on a quick return from a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `locks a long trip through a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(OWN_SCREEN_ALLOWANCE.inWholeMilliseconds)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `stays open on an own trip shorter than a longer chosen delay`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(10 * MINUTE_MS)

        val covers = state.returned(screen, isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(false, covers)
    }

    @Test
    fun `locks after returning from a link opened in the browser`() {
        startedOpen()
        leaveFor(1)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `locks a later leave when the own screen never showed`() {
        startedOpen()
        state.openedOwnScreen()
        state.resumed()
        leaveFor(1)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `locks the next time the app is left some other way`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(1)
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)
        leaveFor(1)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `locks once the app is opened anew during a trip through a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(1)
        val coversOnReturn = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        val coversOnceOpenedAnew = state.openedAnew(isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(listOf(false, true), listOf(coversOnReturn, coversOnceOpenedAnew))
        assertEquals(true, state.isCovered)
    }

    @Test
    fun `counts the chosen delay from when the app was left once it is opened anew during a trip`() {
        val covers =
            listOf(MINUTE_MS - 1, MINUTE_MS).map { awayFor ->
                val delayed = LockState { clock }
                delayed.returned(screen, isOn = false, LockAfter.ONE_MINUTE)
                delayed.openedOwnScreen()
                delayed.left(screen, isStillInTheApp = false, isScreenOn = true)
                clock += awayFor
                delayed.returned(screen, isOn = true, LockAfter.ONE_MINUTE)
                delayed.openedAnew(isOn = true, LockAfter.ONE_MINUTE)
            }

        assertEquals(listOf(false, true), covers)
    }

    @Test
    fun `stays open when opened anew during a trip while the lock is off`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)
        state.returned(screen, isOn = false, LockAfter.IMMEDIATELY)

        assertEquals(false, state.openedAnew(isOn = false, LockAfter.IMMEDIATELY))
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `stays open when something opens the app after its trip is over`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)
        state.resumed()

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `stays open when opened anew after an app was chosen to share with`() {
        startedOpen()
        state.openedOwnScreen()
        state.sharedWithAnApp()
        leaveFor(MINUTE_MS)
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `stays open when the chosen app is reported only after Omnileaf was left`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(1)
        state.sharedWithAnApp()
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `locks when opened anew during the trip after one that shared with an app`() {
        startedOpen()
        state.openedOwnScreen()
        state.sharedWithAnApp()
        leaveFor(1)
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)
        state.resumed()
        state.openedOwnScreen()
        leaveFor(1)
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `locks a new screen opened anew during a trip before the last one says that it closed`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(1)
        state.openedAnew(isOn = true, LockAfter.IMMEDIATELY)

        val covers = state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(true, covers)
    }

    @Test
    fun `asks for no second check when opened anew while already covered`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(OWN_SCREEN_ALLOWANCE.inWholeMilliseconds)
        state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
        assertEquals(true, state.isCovered)
    }

    @Test
    fun `locks at once when opened anew before Android says that the app was left for a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()

        assertEquals(true, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
        assertEquals(true, state.isCovered)
    }

    @Test
    fun `stays open when opened anew before Android says that the app was left and the chosen delay is longer`() {
        startedOpen()
        state.openedOwnScreen()

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.ONE_MINUTE))
    }

    @Test
    fun `stays open when opened anew before Android says that the app was left for the one chosen to share with`() {
        startedOpen()
        state.openedOwnScreen()
        state.sharedWithAnApp()

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `stays open when something opens the app before Android says that it was left while the lock is off`() {
        startedOpen()
        state.openedOwnScreen()

        assertEquals(false, state.openedAnew(isOn = false, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `stays open when something opens the app after it came back from a screen that never took its place`() {
        startedOpen()
        state.openedOwnScreen()
        state.resumed()

        assertEquals(false, state.openedAnew(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `stays covered after a refused check`() {
        state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)

        val outcome = state.answered(screen, ScreenLockAnswer.REFUSED)

        assertEquals(LockOutcome.STAY_COVERED, outcome)
        assertEquals(true, state.isCovered)
    }

    @Test
    fun `uncovers on a confirmed check`() {
        state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)

        val outcome = state.answered(screen, ScreenLockAnswer.CONFIRMED)

        assertEquals(LockOutcome.UNCOVER, outcome)
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `turns the lock off and uncovers when the phone has no screen lock`() {
        state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)

        val outcome = state.answered(screen, ScreenLockAnswer.NO_SCREEN_LOCK)

        assertEquals(LockOutcome.TURN_OFF, outcome)
        assertEquals(false, state.isCovered)
    }

    @Test
    fun `is locked from the moment each delay runs out while the app is away`() {
        startedOpen()
        state.left(screen, isStillInTheApp = false, isScreenOn = true)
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
        state.left(screen, isStillInTheApp = false, isScreenOn = false)
        val whileOff = state.isLocked(isOn = true, LockAfter.IMMEDIATELY)

        val covers = state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(listOf(true, true), listOf(whileOff, covers))
    }

    @Test
    fun `waits out the chosen delay after the phone is put down over a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        state.left(screen, isStillInTheApp = false, isScreenOn = false)
        clock += MINUTE_MS - 1

        val covers = state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)

        assertEquals(false, covers)
    }

    @Test
    fun `is locked at once when the phone is put down during a trip through a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)
        val whileOn = state.isLocked(isOn = true, LockAfter.IMMEDIATELY)

        phoneIsPutDown()

        assertEquals(listOf(false, true), listOf(whileOn, state.isLocked(isOn = true, LockAfter.IMMEDIATELY)))
        assertEquals(true, state.returned(screen, isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `counts the chosen delay from when the phone was put down during a trip through a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(3 * MINUTE_MS)
        phoneIsPutDown()
        clock += MINUTE_MS - 1
        val within = state.isLocked(isOn = true, LockAfter.ONE_MINUTE)
        clock += 1

        assertEquals(listOf(false, true), listOf(within, state.isLocked(isOn = true, LockAfter.ONE_MINUTE)))
    }

    @Test
    fun `stays open when the phone is unlocked and the trip goes on within the chosen delay`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)
        phoneIsPutDown()
        clock += MINUTE_MS - 1

        val covers = state.returned(screen, isOn = true, LockAfter.ONE_MINUTE)

        assertEquals(false, covers)
    }

    @Test
    fun `counts from the first time the phone was put down during a trip`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(0)
        phoneIsPutDown()
        clock += MINUTE_MS - 1
        phoneIsPutDown()
        clock += 1

        assertEquals(true, state.isLocked(isOn = true, LockAfter.ONE_MINUTE))
    }

    @Test
    fun `gives a trip no more time for having the phone put down during it`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(20 * MINUTE_MS)
        phoneIsPutDown()
        clock += 10 * MINUTE_MS

        assertEquals(true, state.isLocked(isOn = true, LockAfter.THIRTY_MINUTES))
    }

    @Test
    fun `gives an own screen no allowance when the phone was put down and lit again before Android says that the app was left`() {
        startedOpen()
        state.openedOwnScreen()
        phoneIsPutDown()
        leaveFor(0)

        assertEquals(true, state.isLocked(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `gives the next screen Omnileaf opens itself its allowance after the phone was put down during the last one`() {
        startedOpen()
        state.openedOwnScreen()
        phoneIsPutDown()
        leaveFor(0)
        state.returned(screen, isOn = false, LockAfter.IMMEDIATELY)
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)

        assertEquals(false, state.isLocked(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `stays open when the phone is put down while the lock is off`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(0)

        phoneIsPutDown()

        assertEquals(false, state.isLocked(isOn = false, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `leaves an ordinary leave as it was when the phone is put down later`() {
        startedOpen()
        leaveFor(MINUTE_MS - 1)
        phoneIsPutDown()
        val within = state.isLocked(isOn = true, LockAfter.ONE_MINUTE)
        clock += 1

        assertEquals(listOf(false, true), listOf(within, state.isLocked(isOn = true, LockAfter.ONE_MINUTE)))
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
            state.left(screen, isStillInTheApp = false, isScreenOn = true)
            phase.incrementAndGet()
            state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)
            phase.incrementAndGet()
            state.answered(screen, ScreenLockAnswer.CONFIRMED)
        }
        phase.set(-1)
        looker.join()

        assertEquals(0, timesOpen.get())
    }

    @Test
    fun `is locked while covered and open again once unlocked`() {
        state.returned(screen, isOn = true, LockAfter.THIRTY_MINUTES)
        val covered = state.isLocked(isOn = true, LockAfter.THIRTY_MINUTES)
        state.answered(screen, ScreenLockAnswer.CONFIRMED)

        assertEquals(listOf(true, false), listOf(covered, state.isLocked(isOn = true, LockAfter.THIRTY_MINUTES)))
    }

    @Test
    fun `covers the next screen after one was closed, whatever the delay`() {
        val covers =
            LockAfter.entries.map { lockAfter ->
                val delayed = LockState { clock }
                delayed.returned(screen, isOn = false, lockAfter)
                delayed.closed(screen)
                delayed.returned(nextScreen, isOn = true, lockAfter)
            }

        assertEquals(LockAfter.entries.map { true }, covers)
    }

    @Test
    fun `ignores the late stop of a closed screen once the next one is open`() {
        startedOpen()
        state.closed(screen)
        openedNextScreen()

        state.left(screen, isStillInTheApp = false, isScreenOn = true)
        state.closed(screen)

        assertEquals(false, state.isLocked(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `stays covered through the late stop of a closed screen`() {
        startedOpen()
        state.closed(screen)
        state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY)

        state.left(screen, isStillInTheApp = false, isScreenOn = true)
        state.closed(screen)

        assertEquals(true, state.isCovered)
    }

    @Test
    fun `still notices the next screen being left after the late stop of a closed one`() {
        startedOpen()
        state.closed(screen)
        openedNextScreen()
        state.left(screen, isStillInTheApp = false, isScreenOn = true)

        state.left(nextScreen, isStillInTheApp = false, isScreenOn = true)

        assertEquals(true, state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `ignores what a closed screen's prompt answers once the next one shows`() {
        startedOpen()
        state.closed(screen)
        state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY)
        val confirmedLate = state.answered(screen, ScreenLockAnswer.CONFIRMED)
        val coveredThen = state.isCovered
        state.answered(nextScreen, ScreenLockAnswer.CONFIRMED)
        val refusedLate = state.answered(screen, ScreenLockAnswer.REFUSED)

        assertEquals(LockOutcome.STAY_COVERED to LockOutcome.STAY_COVERED, confirmedLate to refusedLate)
        assertEquals(true to false, coveredThen to state.isCovered)
    }

    @Test
    fun `covers a screen that shows while another one is still shown`() {
        startedOpen()

        val covers = state.returned(nextScreen, isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `stays open once a rebuilt screen shows in place of the last one`() {
        startedOpen()
        state.left(screen, isStillInTheApp = true, isScreenOn = true)

        val covers = state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `waits out the delay in a screen Android made again after it was left`() {
        val covers =
            listOf(MINUTE_MS - 1, MINUTE_MS).map { awayFor ->
                val delayed = LockState { clock }
                delayed.returned(screen, isOn = false, LockAfter.ONE_MINUTE)
                delayed.left(screen, isStillInTheApp = false, isScreenOn = true)
                clock += awayFor
                delayed.returned(nextScreen, isOn = true, LockAfter.ONE_MINUTE)
            }

        assertEquals(listOf(false, true), covers)
    }

    @Test
    fun `stays open when the picker answers into a screen Android made again`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(MINUTE_MS)

        val covers = state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY)

        assertEquals(false, covers)
    }

    @Test
    fun `covers the next screen when the app was taken out of Recents over a screen Omnileaf opened itself`() {
        startedOpen()
        state.openedOwnScreen()
        leaveFor(1)
        state.closed(screen)

        val covers = state.returned(nextScreen, isOn = true, LockAfter.THIRTY_MINUTES)

        assertEquals(true, covers)
    }

    @Test
    fun `is locked after closing once the chosen delay has run out`() {
        startedOpen()
        state.closed(screen)
        clock += MINUTE_MS - 1
        val before = state.isLocked(isOn = true, LockAfter.ONE_MINUTE)
        state.left(screen, isStillInTheApp = false, isScreenOn = true)
        clock += 1

        assertEquals(false to true, before to state.isLocked(isOn = true, LockAfter.ONE_MINUTE))
    }

    /** Another app can open a share's link in a process that shows no screen, and Android may have ended the one that did. */
    @Test
    fun `is not locked in a process the app was never opened in`() {
        assertEquals(false, state.isLocked(isOn = true, LockAfter.IMMEDIATELY))
    }

    private fun startedOpen() {
        state.returned(screen, isOn = false, LockAfter.ONE_MINUTE)
    }

    private fun openedNextScreen() {
        state.returned(nextScreen, isOn = true, LockAfter.IMMEDIATELY)
        state.answered(nextScreen, ScreenLockAnswer.CONFIRMED)
    }

    private fun phoneIsPutDown() {
        state.screenWentOff(isMaybeLate = false, isOn = true, LockAfter.IMMEDIATELY)
    }

    private fun leaveFor(ms: Long) {
        state.left(screen, isStillInTheApp = false, isScreenOn = true)
        clock += ms
    }
}
