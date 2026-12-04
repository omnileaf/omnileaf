package app.omnileaf

import org.junit.Test

class ScreenReaderStatusTest {
    @Test
    fun `reports a screen reader when touch exploration is enabled`() {
        val reply = screenReaderStatus(true)

        assertJson("""{"running":true}""", reply)
    }

    @Test
    fun `reports no screen reader when touch exploration is disabled`() {
        val reply = screenReaderStatus(false)

        assertJson("""{"running":false}""", reply)
    }

    @Test
    fun `reports no screen reader when the accessibility service is unavailable`() {
        val reply = screenReaderStatus(null)

        assertJson("""{"running":false}""", reply)
    }
}
