package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private const val READER = 0x101010
private const val DARK_SHELL = 0x0B0F0C

class PageBackdropTest {
    private val page = PageBackdrop(READER, SurfaceTheme.LIGHT)

    @Test
    fun `covers the page in its own colour while its theme still holds`() {
        assertEquals(READER, page.coverColour(SurfaceTheme.LIGHT) { error("no other colour needed") })
    }

    @Test
    fun `covers a page that has yet to follow the phone into dark mode in the dark colour`() {
        assertEquals(DARK_SHELL, page.coverColour(SurfaceTheme.DARK) { DARK_SHELL })
    }
}
