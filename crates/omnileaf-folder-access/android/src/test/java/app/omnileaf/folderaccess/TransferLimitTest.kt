package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Test

class TransferLimitTest {
    @Test
    fun `gives a minute and a second for every 256 KiB`() {
        val limits = listOf(0L, 256L * 1024, 32L * 1024 * 1024).map { transferLimit(it).seconds }

        assertEquals(listOf(60L, 61L, 188L), limits)
    }

    @Test
    fun `gives up on the last answer a few seconds before whoever waits for the whole transfer does`() {
        val early = listOf(0L, 32L * 1024 * 1024).map { transferLimit(it) - lastAnswerLimit(it) }

        assertEquals(List(2) { 5L }, early.map { it.seconds })
    }
}
