package app.omnileaf

import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Test

class LockCoverReachTest {
    @Test
    fun `lets TalkBack scroll the cover while keys never stop on its scroll area`() {
        val reach = listOf(SCROLLER_ACCESSIBILITY, IS_SCROLLER_KEY_FOCUSABLE)

        assertEquals(listOf(View.IMPORTANT_FOR_ACCESSIBILITY_YES, false), reach)
    }
}
