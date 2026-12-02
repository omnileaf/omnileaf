package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private const val LARGER_FONT = 1.3f
private const val SMALLER_FONT = 0.85f
private const val EXACT = 0.0

class SystemFontScaleTest {
    @Test
    fun `reads the font scale as the text zoom the web view draws with`() {
        assertEquals(1.3, zoomedTextScale(LARGER_FONT), EXACT)
        assertEquals(0.85, zoomedTextScale(SMALLER_FONT), EXACT)
    }

    @Test
    fun `drops the part of a percentage the web view drops`() {
        assertEquals(1.23, zoomedTextScale(1.236f), EXACT)
    }

    @Test
    fun `tells the page the font scale it starts with`() {
        val told = mutableListOf<Double>()

        FontScaleChanges(told::add).follow(1f)

        assertEquals(listOf(1.0), told)
    }

    @Test
    fun `tells the page each time the font size changes`() {
        val told = mutableListOf<Double>()
        val changes = FontScaleChanges(told::add)

        listOf(1f, LARGER_FONT, SMALLER_FONT, 1f).forEach(changes::follow)

        assertEquals(listOf(1.0, 1.3, 0.85, 1.0), told)
    }

    @Test
    fun `tells the page nothing when another setting changes the configuration`() {
        val told = mutableListOf<Double>()
        val changes = FontScaleChanges(told::add)

        listOf(LARGER_FONT, LARGER_FONT).forEach(changes::follow)

        assertEquals(listOf(1.3), told)
    }

    @Test
    fun `tells the page nothing for a change too small to change the text zoom`() {
        val told = mutableListOf<Double>()
        val changes = FontScaleChanges(told::add)

        listOf(1.3f, 1.3049f).forEach(changes::follow)

        assertEquals(listOf(1.3), told)
    }
}
