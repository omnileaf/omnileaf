package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DocumentPlaceTest {
    @Test
    fun `names the documents below the tree's top down to the document`() {
        val below = idsBelowTop(listOf("top", "series", "book"), "top")

        assertEquals(listOf("series", "book"), below)
    }

    @Test
    fun `vouches for no path that starts away from the tree's top`() {
        assertNull(idsBelowTop(listOf("elsewhere", "series", "book"), "top"))
    }

    @Test
    fun `vouches for nothing when the provider traced no path`() {
        assertNull(idsBelowTop(null, "top"))
    }
}
