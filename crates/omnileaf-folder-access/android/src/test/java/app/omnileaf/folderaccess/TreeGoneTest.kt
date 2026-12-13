package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

private const val TREE = "content://documents.test/tree/primary%3AOld%20comics"

class TreeGoneTest {
    @Test
    fun `accepts a tree whose top answers with its one row`() {
        var queries = 0

        requireTopAnswers(TREE) {
            queries++
            1
        }

        assertEquals(1, queries)
    }

    @Test
    fun `refuses a tree whose provider answers with no cursor`() {
        val outcome = runCatching { requireTopAnswers(TREE) { null } }

        assertTrue(outcome.exceptionOrNull() is TreeGone)
    }

    @Test
    fun `refuses a tree whose provider answers with no row`() {
        val outcome = runCatching { requireTopAnswers(TREE) { 0 } }

        assertTrue(outcome.exceptionOrNull() is TreeGone)
    }
}
