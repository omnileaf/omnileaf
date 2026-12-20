package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SystemReducedMotionTest {
    @Test
    fun `reads an animator duration scale of 0 as animations removed`() {
        assertTrue(isMotionRemoved(0f))
    }

    @Test
    fun `reads the default and a slowed scale as animations kept`() {
        assertFalse(isMotionRemoved(1f))
        assertFalse(isMotionRemoved(5f))
    }

    @Test
    fun `tells the page the setting it starts with`() {
        val told = mutableListOf<Boolean>()

        ReducedMotionChanges({ 0f }, told::add).check()

        assertEquals(listOf(true), told)
    }

    @Test
    fun `tells the page each time Remove animations turns on or off`() {
        var scale = 1f
        val told = mutableListOf<Boolean>()
        val changes = ReducedMotionChanges({ scale }, told::add)

        changes.check()
        scale = 0f
        changes.check()
        scale = 1f
        changes.check()

        assertEquals(listOf(false, true, false), told)
    }

    @Test
    fun `tells the page nothing when the scale changes but animations stay kept`() {
        var scale = 1f
        val told = mutableListOf<Boolean>()
        val changes = ReducedMotionChanges({ scale }, told::add)

        changes.check()
        scale = 0.5f
        changes.check()

        assertEquals(listOf(false), told)
    }

    @Test
    fun `tells the page nothing when it is checked again with the same setting`() {
        val told = mutableListOf<Boolean>()
        val changes = ReducedMotionChanges({ 0f }, told::add)

        changes.check()
        changes.check()

        assertEquals(listOf(true), told)
    }
}
