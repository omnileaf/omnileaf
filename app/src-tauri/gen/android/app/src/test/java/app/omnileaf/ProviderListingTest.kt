package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.time.Duration

private val WAIT: Duration = Duration.ofSeconds(5)

class ProviderListingTest {
    private val closed = mutableListOf<List<String>>()

    private inner class Answer(
        private val names: List<String>,
        override val isLoading: Boolean = false,
        override val error: String? = null,
    ) : ProviderListing<List<String>> {
        override fun read(): List<String> = names

        override fun awaitMore(limit: Duration) = Unit

        override fun close() {
            closed += names
        }
    }

    private fun listed(
        vararg answers: Answer,
        limit: Duration = WAIT,
    ): List<String> {
        val left = answers.toMutableList()
        return wholeListing(limit) { if (left.size > 1) left.removeAt(0) else left.single() }
    }

    @Test
    fun `reads a listing its provider holds whole, an empty one included`() {
        assertEquals(listOf("copy"), listed(Answer(listOf("copy"))))
        assertEquals(emptyList<String>(), listed(Answer(emptyList())))
    }

    @Test
    fun `waits for a listing its provider is still loading, and closes each answer`() {
        assertEquals(listOf("copy"), listed(Answer(emptyList(), isLoading = true), Answer(listOf("copy"))))
        assertEquals(listOf(emptyList(), listOf("copy")), closed)
    }

    @Test
    fun `a listing still loading once the wait is over failed rather than being empty`() {
        assertThrows(IllegalStateException::class.java) {
            listed(Answer(emptyList(), isLoading = true), limit = Duration.ZERO)
        }
    }

    @Test
    fun `a listing its provider could not load failed, whatever rows it had`() {
        assertThrows(IllegalStateException::class.java) { listed(Answer(listOf("copy"), error = "offline")) }
        assertThrows(IllegalStateException::class.java) {
            listed(Answer(emptyList(), isLoading = true), Answer(emptyList(), error = "offline"))
        }
    }
}
