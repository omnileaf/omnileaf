package app.omnileaf

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StatusBarAppearanceTest {
    @Test
    fun aCoverUsesItsOwnIconsAndRestoresTheStyleItCovered() {
        var areDark = false
        val appearance = StatusBarAppearance(current = { areDark }, draw = { areDark = it })

        appearance.showCover(true)
        assertTrue(areDark)

        appearance.showCover(null)
        assertFalse(areDark)
    }

    @Test
    fun aPageRequestWhileCoveredIsRestoredAfterUnlock() {
        var areDark = true
        val appearance = StatusBarAppearance(current = { areDark }, draw = { areDark = it })

        appearance.showCover(true)
        areDark = appearance.forPage(false)
        assertTrue(areDark)

        appearance.showCover(false)
        assertFalse(areDark)
        appearance.showCover(true)
        assertTrue(areDark)

        appearance.showCover(null)
        assertFalse(areDark)
    }
}
