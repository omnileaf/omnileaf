package app.omnileaf

import android.content.pm.ActivityInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ScreenOrientationTest {
    @Test
    fun `only explicit preferences require a display that accepts rotation locks`() {
        assertEquals(false, ScreenOrientation.FollowDevice.isManual)
        assertEquals(false, ScreenOrientation.PortraitOnPhones.isManual)
        assertEquals(true, ScreenOrientation.Portrait.isManual)
        assertEquals(true, ScreenOrientation.Landscape.isManual)
    }

    @Test
    fun `reader commands select separate system portrait and landscape policies`() {
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, screenOrientationFromCommand("followDevice")?.requestedOn(400))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT, screenOrientationFromCommand("portrait")?.requestedOn(800))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE, screenOrientationFromCommand("landscape")?.requestedOn(800))
        assertNull(screenOrientationFromCommand("unknown"))
    }

    @Test
    fun `app policy keeps phones upright and leaves tablets free to turn`() {
        val appPolicy = screenOrientationFromCommand("portraitOnPhones")

        assertEquals(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT, appPolicy?.requestedOn(599))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, appPolicy?.requestedOn(600))
    }

    @Test
    fun `newer Android ignores locks on large displays and multi window cannot turn the display`() {
        assertEquals(true, supportsManualOrientation(35, 800, false))
        assertEquals(true, supportsManualOrientation(36, 599, false))
        assertEquals(false, supportsManualOrientation(36, 600, false))
        assertEquals(false, supportsManualOrientation(37, 800, false))
        assertEquals(false, supportsManualOrientation(35, 400, true))
    }
}
