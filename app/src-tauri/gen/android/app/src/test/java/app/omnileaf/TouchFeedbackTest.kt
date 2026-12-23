package app.omnileaf

import androidx.core.view.HapticFeedbackConstantsCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TouchFeedbackTest {
    @Test
    fun `asks Android for the response made for each action`() {
        assertEquals(HapticFeedbackConstantsCompat.TOGGLE_ON, hapticConstant("toggleOn"))
        assertEquals(HapticFeedbackConstantsCompat.TOGGLE_OFF, hapticConstant("toggleOff"))
        assertEquals(HapticFeedbackConstantsCompat.SEGMENT_TICK, hapticConstant("selection"))
        assertEquals(HapticFeedbackConstantsCompat.CONFIRM, hapticConstant("confirm"))
    }

    @Test
    fun `knows no response for any other action`() {
        assertNull(hapticConstant("pageTurn"))
        assertNull(hapticConstant(null))
    }

    @Test
    fun `answers on phones and stays still on tablets and unknown screens`() {
        assertTrue(isPhone(320))
        assertTrue(isPhone(599))
        assertFalse(isPhone(600))
        assertFalse(isPhone(0))
    }
}
