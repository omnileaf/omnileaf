package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TreeGoneTest {
    @Test
    fun `accepts a tree whose top answers with its one row`() {
        var queries = 0

        requireTopAnswers {
            queries++
            1
        }

        assertEquals(1, queries)
    }

    @Test
    fun `refuses a tree whose provider answers with no cursor`() {
        val outcome = runCatching { requireTopAnswers { null } }

        assertTrue(outcome.exceptionOrNull() is TreeGone)
    }

    @Test
    fun `refuses a tree whose provider answers with no row`() {
        val outcome = runCatching { requireTopAnswers { 0 } }

        assertTrue(outcome.exceptionOrNull() is TreeGone)
    }
}
