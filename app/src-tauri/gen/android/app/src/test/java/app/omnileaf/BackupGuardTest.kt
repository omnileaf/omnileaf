package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class BackupGuardTest {
    private val lines = mutableListOf<String>()
    private val log = PrivateLog { _, line -> lines += line }

    @Test
    fun `a native library that fails to load is logged instead of ending the process`() {
        val answer: Int? = guarded(log) { throw UnsatisfiedLinkError("no omnileaf_app") }

        assertEquals(null to listOf("backup_failed reason=unable_to_process"), answer to lines)
    }

    @Test
    fun `an exception the engine left pending is logged instead of ending the process`() {
        val answer: Int? = guarded(log) { throw IllegalStateException("pending") }

        assertEquals(null to listOf("backup_failed reason=unknown"), answer to lines)
    }

    @Test
    fun `passes the engine's answer through`() {
        assertEquals(8, guarded(log) { 8 })
    }

    @Test
    fun `tells Android the job is done even when the work throws`() {
        var finished = false

        assertThrows(IllegalStateException::class.java) {
            finishing({ throw IllegalStateException("broke") }) { finished = true }
        }

        assertTrue(finished)
    }
}
