package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private const val MINUTE_MS = 60_000L

class LateScreenOffTest {
    private var clock = 0L
    private val state = LockState { clock }
    private val screen = LockedScreen()

    @Test
    fun `counts the chosen delay from when the app was left`() {
        leaveFor(MINUTE_MS - 1, LockAfter.ONE_MINUTE)
        hearLate(LockAfter.ONE_MINUTE)
        val within = state.isLocked(isOn = true, LockAfter.ONE_MINUTE)
        clock += 1

        assertEquals(listOf(false, true), listOf(within, state.isLocked(isOn = true, LockAfter.ONE_MINUTE)))
        assertEquals(true, state.returned(screen, isOn = true, LockAfter.ONE_MINUTE))
    }

    @Test
    fun `is locked at once when set to lock immediately`() {
        leaveFor(0, LockAfter.IMMEDIATELY)

        hearLate(LockAfter.IMMEDIATELY)

        assertEquals(true, state.isLocked(isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `covers a screen that is back from a trip as long as the chosen delay`() {
        val covers =
            listOf(LockAfter.IMMEDIATELY to 0L, LockAfter.ONE_MINUTE to MINUTE_MS - 1, LockAfter.ONE_MINUTE to MINUTE_MS)
                .map { (lockAfter, awayMs) ->
                    LateScreenOffTest().run {
                        comeBackAfter(awayMs, lockAfter)
                        hearLate(lockAfter) to state.isLocked(isOn = true, lockAfter)
                    }
                }

        assertEquals(listOf(true to true, false to false, true to true), covers)
    }

    @Test
    fun `leaves a screen open that has been back for a while`() {
        comeBackAfter(MINUTE_MS, LockAfter.IMMEDIATELY)
        clock += LATE_NEWS_LIMIT.inWholeMilliseconds

        assertEquals(false, hearLate(LockAfter.IMMEDIATELY))
    }

    @Test
    fun `leaves a screen open while the lock is off`() {
        comeBackAfter(MINUTE_MS, LockAfter.IMMEDIATELY)

        assertEquals(false, hearLate(LockAfter.IMMEDIATELY, isOn = false))
    }

    @Test
    fun `leaves a screen open that was never left`() {
        state.returned(screen, isOn = false, LockAfter.IMMEDIATELY)

        assertEquals(false, hearLate(LockAfter.IMMEDIATELY))
    }

    @Test
    fun `leaves a screen open when the phone goes dark only after its trip`() {
        comeBackAfter(MINUTE_MS, LockAfter.IMMEDIATELY)

        assertEquals(false, state.screenWentOff(isMaybeLate = false, isOn = true, LockAfter.IMMEDIATELY))
    }

    @Test
    fun `asks once for each trip, however often the news of it comes`() {
        val again =
            listOf(true, false).map { isHeardBeforeTheReturn ->
                LateScreenOffTest().run {
                    leaveFor(0, LockAfter.IMMEDIATELY)
                    if (isHeardBeforeTheReturn) hearLate(LockAfter.IMMEDIATELY)
                    state.returned(screen, isOn = true, LockAfter.IMMEDIATELY)
                    if (!isHeardBeforeTheReturn) hearLate(LockAfter.IMMEDIATELY)
                    state.answered(screen, ScreenLockAnswer.CONFIRMED)
                    hearLate(LockAfter.IMMEDIATELY)
                }
            }

        assertEquals(listOf(false, false), again)
    }

    private fun hearLate(
        lockAfter: LockAfter,
        isOn: Boolean = true,
    ): Boolean = state.screenWentOff(isMaybeLate = true, isOn, lockAfter)

    private fun leaveFor(
        ms: Long,
        lockAfter: LockAfter,
    ) {
        state.returned(screen, isOn = false, lockAfter)
        state.openedOwnScreen()
        state.left(screen, isStillInTheApp = false, isScreenOn = true)
        clock += ms
    }

    private fun comeBackAfter(
        ms: Long,
        lockAfter: LockAfter,
    ) {
        leaveFor(ms, lockAfter)
        assertEquals(false, state.returned(screen, isOn = true, lockAfter))
        state.resumed()
    }
}
