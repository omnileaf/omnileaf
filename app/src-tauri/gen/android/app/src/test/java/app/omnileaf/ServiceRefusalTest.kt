package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

class ServiceRefusalTest {
    private val lines = mutableListOf<String>()
    private val log = PrivateLog { _, line -> lines += line }

    @Test
    fun `an app too long away is logged and never reaches the work`() {
        val isStarted = unlessRefused(log) { throw IllegalStateException("not allowed to start service") }

        assertEquals(false to listOf("backup_not_kept_going reason=refused"), isStarted to lines)
    }

    @Test
    fun `a permission Android withholds is logged and never reaches the work`() {
        val isStarted = unlessRefused(log) { throw SecurityException("no permission") }

        assertEquals(false to listOf("backup_not_kept_going reason=unable_to_process"), isStarted to lines)
    }

    @Test
    fun `a started service logs nothing`() {
        assertEquals(true to emptyList<String>(), unlessRefused(log) {} to lines)
    }
}
