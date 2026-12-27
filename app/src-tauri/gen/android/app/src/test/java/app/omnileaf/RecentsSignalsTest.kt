package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private class HandDelays : Delays {
    private class Waiting(
        val endsAt: Long,
        val action: () -> Unit,
    )

    private var now = 0L
    private var waiting = emptyList<Waiting>()

    override fun start(
        waitMs: Long,
        action: () -> Unit,
    ): () -> Unit {
        val started = Waiting(now + waitMs, action)
        waiting = waiting + started
        return { waiting = waiting - started }
    }

    fun pass(ms: Long) {
        now += ms
        val (ended, left) = waiting.partition { it.endsAt <= now }
        waiting = left
        ended.sortedBy(Waiting::endsAt).forEach { it.action() }
    }
}

class RecentsSignalsTest {
    private val rule = RecentsCoverRule()
    private val delays = HandDelays()
    private val seen = mutableListOf<Boolean>()
    private val signals = RecentsSignals(rule, delays) { seen.add(isHidden()) }

    private fun isHidden(): Boolean = rule.hidesPage(isLockOn = true, isBesideAnotherApp = false)

    private fun isDrawnHidden(): Boolean = seen.last()

    private fun openTheApp() {
        signals.frontChanged(isInFront = true)
        signals.focusChanged(hasFocus = true)
        delays.pass(LONG_MS)
        seen.clear()
    }

    private fun openTheShade() {
        signals.focusChanged(hasFocus = false)
        delays.pass(LONG_MS)
        seen.clear()
    }

    @Test
    fun `keeps the page hidden from recent apps being opened over the shade to its close on Android 14`() {
        openTheApp()
        openTheShade()

        signals.frontChanged(isInFront = false)
        signals.recentsAskedFor()
        delays.pass(80)
        signals.focusChanged(hasFocus = true)
        delays.pass(220)
        signals.focusChanged(hasFocus = false)
        delays.pass(LONG_MS)

        assertEquals(listOf(true), seen.distinct())
        signals.frontChanged(isInFront = true)
        signals.focusChanged(hasFocus = true)
        assertEquals(false, isDrawnHidden())
    }

    @Test
    fun `keeps the page hidden from recent apps being opened over the shade to its close on Android 12`() {
        openTheApp()
        openTheShade()

        signals.recentsAskedFor()
        delays.pass(80)
        signals.focusChanged(hasFocus = true)
        delays.pass(220)
        signals.focusChanged(hasFocus = false)
        delays.pass(LONG_MS)

        assertEquals(listOf(true), seen.distinct())
        signals.focusChanged(hasFocus = true)
        assertEquals(false, isDrawnHidden())
    }

    @Test
    fun `gives the page back at once when a swipe to recent apps is let go of early on Android 12`() {
        openTheApp()

        signals.recentsAskedFor()
        signals.focusChanged(hasFocus = false)
        signals.focusChanged(hasFocus = true)

        assertEquals(false, isDrawnHidden())
    }

    @Test
    fun `gives the page back when recent apps never opens`() {
        openTheApp()

        signals.recentsAskedFor()
        assertEquals(true, isDrawnHidden())
        delays.pass(LONG_MS)

        assertEquals(false, isDrawnHidden())
    }

    @Test
    fun `gives a remade screen its page once it keeps the focus`() {
        signals.focusChanged(hasFocus = true)
        assertEquals(true, isDrawnHidden())

        delays.pass(LONG_MS)

        assertEquals(false, isDrawnHidden())
    }

    @Test
    fun `counts no focus the app had before it left the front`() {
        openTheApp()
        signals.focusChanged(hasFocus = false)
        signals.focusChanged(hasFocus = true)
        delays.pass(MOMENT_MS)

        signals.frontChanged(isInFront = false)
        delays.pass(LONG_MS)

        assertEquals(true, isDrawnHidden())
    }

    @Test
    fun `keeps the page hidden behind another app through short turns of focus`() {
        openTheApp()

        signals.frontChanged(isInFront = false)
        signals.focusChanged(hasFocus = false)
        signals.focusChanged(hasFocus = true)
        delays.pass(MOMENT_MS)
        signals.focusChanged(hasFocus = false)
        delays.pass(LONG_MS)

        assertEquals(true, isDrawnHidden())
    }

    @Test
    fun `says nothing more once stopped`() {
        openTheApp()
        signals.focusChanged(hasFocus = true)
        signals.recentsAskedFor()
        seen.clear()

        signals.stop()
        delays.pass(LONG_MS)

        assertEquals(emptyList<Boolean>(), seen)
    }

    private companion object {
        const val MOMENT_MS = 500L
        const val LONG_MS = 5_000L
    }
}
