package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

class WindowSpanTest {
    private val phone = WindowSpan(width = 1080, height = 2400)
    private val tablet = WindowSpan(width = 2560, height = 1600)

    @Test
    fun `takes the upper half of a phone for one side of a split screen`() {
        assertEquals(true, WindowSpan(width = 1080, height = 1185).isOneSideOf(phone))
    }

    @Test
    fun `takes a half that Android 14 leaves a little room beside for one side of a split screen`() {
        assertEquals(true, WindowSpan(width = 1070, height = 1187).isOneSideOf(phone))
    }

    @Test
    fun `takes the left half of a tablet for one side of a split screen`() {
        assertEquals(true, WindowSpan(width = 1268, height = 1600).isOneSideOf(tablet))
    }

    @Test
    fun `takes a free window for no side of a split screen`() {
        assertEquals(false, WindowSpan(width = 577, height = 1080).isOneSideOf(phone))
    }

    @Test
    fun `takes a large free window on a tablet for no side of a split screen`() {
        assertEquals(false, WindowSpan(width = 2048, height = 1280).isOneSideOf(tablet))
    }
}
