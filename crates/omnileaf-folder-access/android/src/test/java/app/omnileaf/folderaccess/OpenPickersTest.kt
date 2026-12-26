package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val FIRST = 1L
private const val SECOND = 2L

class OpenPickersTest {
    private val pickers = OpenPickers<String>()
    private val givenUp = mutableListOf<Long>()

    private fun open(
        picker: Long,
        screen: String,
    ) = pickers.opened(picker, screen) { givenUp += picker }

    @Test
    fun `an answered picker is given up by nothing that happens to its screen later`() {
        open(FIRST, "screen")

        val isHeard = pickers.answered(FIRST)
        pickers.screenDestroyed("screen", isClosedForGood = true)
        pickers.screenMade("another screen", isRebuilt = false)

        assertTrue(isHeard)
        assertEquals(emptyList<Long>(), givenUp)
    }

    @Test
    fun `a picker is given up once its screen closes for good`() {
        open(FIRST, "screen")

        pickers.screenDestroyed("screen", isClosedForGood = true)

        assertEquals(listOf(FIRST), givenUp)
    }

    @Test
    fun `a picker still answers once Android has rebuilt its screen`() {
        open(FIRST, "screen")

        pickers.screenDestroyed("screen", isClosedForGood = false)
        pickers.screenMade("rebuilt screen", isRebuilt = true)

        assertEquals(emptyList<Long>(), givenUp)
        assertTrue(pickers.answered(FIRST))
    }

    @Test
    fun `a picker is given up once the screen rebuilt under it closes for good`() {
        open(FIRST, "screen")
        pickers.screenDestroyed("screen", isClosedForGood = false)
        pickers.screenMade("rebuilt screen", isRebuilt = true)

        pickers.screenDestroyed("rebuilt screen", isClosedForGood = true)

        assertEquals(listOf(FIRST), givenUp)
    }

    @Test
    fun `a picker whose screen never came back is given up by the next new screen`() {
        open(FIRST, "screen")
        pickers.screenDestroyed("screen", isClosedForGood = false)
        val whileNoScreen = givenUp.toList()

        pickers.screenMade("new screen", isRebuilt = false)

        assertEquals(emptyList<Long>(), whileNoScreen)
        assertEquals(listOf(FIRST), givenUp)
    }

    @Test
    fun `a new screen's picker outlives the end of the screen before it`() {
        open(FIRST, "screen")
        pickers.screenMade("new screen", isRebuilt = false)
        open(SECOND, "new screen")

        pickers.screenDestroyed("screen", isClosedForGood = true)

        assertEquals(listOf(FIRST), givenUp)
        assertTrue(pickers.answered(SECOND))
    }

    @Test
    fun `a late answer from a picker given up is not heard and leaves the newer picker open`() {
        open(FIRST, "screen")
        pickers.screenDestroyed("screen", isClosedForGood = true)
        pickers.screenMade("new screen", isRebuilt = false)
        open(SECOND, "new screen")

        val isLateHeard = pickers.answered(FIRST)
        pickers.screenDestroyed("new screen", isClosedForGood = true)

        assertFalse(isLateHeard)
        assertEquals(listOf(FIRST, SECOND), givenUp)
    }
}
