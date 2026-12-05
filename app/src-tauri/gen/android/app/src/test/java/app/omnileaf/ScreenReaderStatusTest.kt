package app.omnileaf

import org.junit.Assert.assertThrows
import org.junit.Test

class ScreenReaderStatusTest {
    @Test
    fun `reports a screen reader when touch exploration is enabled`() {
        val reply = screenReaderStatus(true) { error("touch exploration already answered") }

        assertJson("""{"running":true}""", reply)
    }

    @Test
    fun `reports a screen reader with spoken feedback and touch exploration off`() {
        val reply = screenReaderStatus(false) { true }

        assertJson("""{"running":true}""", reply)
    }

    @Test
    fun `reports no screen reader when neither accessibility signal is enabled`() {
        val reply = screenReaderStatus(false) { false }

        assertJson("""{"running":false}""", reply)
    }

    @Test
    fun `reports no screen reader when the accessibility manager is unavailable`() {
        val reply = screenReaderStatus(null) { error("the accessibility manager is missing") }

        assertJson("""{"running":false}""", reply)
    }

    @Test
    fun `passes a failed spoken feedback query to the bridge`() {
        assertThrows(SecurityException::class.java) {
            screenReaderStatus(false) { throw SecurityException("accessibility query refused") }
        }
    }
}
