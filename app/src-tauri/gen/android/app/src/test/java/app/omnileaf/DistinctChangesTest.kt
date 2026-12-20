package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

class DistinctChangesTest {
    @Test
    fun `tells the first value it follows`() {
        val told = mutableListOf<String>()

        DistinctChanges(told::add).follow("standard")

        assertEquals(listOf("standard"), told)
    }

    @Test
    fun `tells each change and nothing for a repeat`() {
        val told = mutableListOf<Boolean>()
        val changes = DistinctChanges(told::add)

        listOf(false, false, true, true, false).forEach(changes::follow)

        assertEquals(listOf(false, true, false), told)
    }
}
