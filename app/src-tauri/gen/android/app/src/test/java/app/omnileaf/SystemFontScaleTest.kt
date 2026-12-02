package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private const val LARGER_FONT = 1.3f
private const val SMALLER_FONT = 0.85f

class SystemFontScaleTest {
    @Test
    fun `tells the page the text zoom it starts with`() {
        val told = mutableListOf<Int>()

        FontScaleChanges(told::add).follow(1f)

        assertEquals(listOf(100), told)
    }

    @Test
    fun `tells the page each time the font size changes`() {
        val told = mutableListOf<Int>()
        val changes = FontScaleChanges(told::add)

        listOf(1f, LARGER_FONT, SMALLER_FONT, 1f).forEach(changes::follow)

        assertEquals(listOf(100, 130, 85, 100), told)
    }

    @Test
    fun `tells the page nothing when another setting changes the configuration`() {
        val told = mutableListOf<Int>()
        val changes = FontScaleChanges(told::add)

        listOf(LARGER_FONT, LARGER_FONT).forEach(changes::follow)

        assertEquals(listOf(130), told)
    }

    @Test
    fun `tells the page nothing for a change too small to change the text zoom`() {
        val told = mutableListOf<Int>()
        val changes = FontScaleChanges(told::add)

        listOf(1.3f, 1.3049f).forEach(changes::follow)

        assertEquals(listOf(130), told)
    }
}
