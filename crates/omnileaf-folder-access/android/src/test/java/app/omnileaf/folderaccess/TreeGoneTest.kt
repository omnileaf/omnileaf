package app.omnileaf.folderaccess

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.time.Duration.Companion.seconds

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

    @Test
    fun `says a folder is not there only once its provider found none`() =
        runTest {
            val found = isThere {}
            val gone = isThere { throw TreeGone() }
            val slow = isThere { throw CallTimedOut(1.seconds) }
            val keptOut = isThere { throw SecurityException("no grant") }

            assertEquals(listOf(true, false, true, true), listOf(found, gone, slow, keptOut))
        }
}
