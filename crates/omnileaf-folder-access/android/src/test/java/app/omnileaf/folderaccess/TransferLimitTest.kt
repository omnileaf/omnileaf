package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Test

class TransferLimitTest {
    @Test
    fun `gives a minute and a second for every 256 KiB`() {
        val limits = listOf(0L, 256L * 1024, 32L * 1024 * 1024).map { transferLimit(it).seconds }

        assertEquals(listOf(60L, 61L, 188L), limits)
    }
}
