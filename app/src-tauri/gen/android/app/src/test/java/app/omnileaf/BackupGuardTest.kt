package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class BackupGuardTest {
    private val lines = mutableListOf<String>()
    private val log = PrivateLog { _, line -> lines += line }
    private var failures = 0
    private val failed = { failures += 1 }

    @Test
    fun `a native library that fails to load is logged instead of ending the process`() {
        val answer: Int? = guarded(log, failed) { throw UnsatisfiedLinkError("no omnileaf_app") }

        assertEquals(null to listOf("backup_failed reason=unable_to_process"), answer to lines)
        assertEquals(1, failures)
    }

    @Test
    fun `an exception the engine left pending is logged instead of ending the process`() {
        val answer: Int? = guarded(log, failed) { throw IllegalStateException("pending") }

        assertEquals(null to listOf("backup_failed reason=unknown"), answer to lines)
        assertEquals(1, failures)
    }

    @Test
    fun `passes the engine's answer through`() {
        assertEquals(8 to 0, guarded(log, failed) { 8 } to failures)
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
