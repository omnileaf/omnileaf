package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class TreeGrantTest {
    @Test
    fun `takes read and write together when the provider allows both`() {
        val attempts = mutableListOf<Int>()

        val taken = takeTreeGrant { flags -> attempts += flags }

        assertEquals(listOf(READ_WRITE_GRANT), attempts)
        assertEquals(READ_WRITE_GRANT, taken)
    }

    @Test
    fun `falls back to a read grant when the provider refuses to persist writing`() {
        val attempts = mutableListOf<Int>()

        val taken =
            takeTreeGrant { flags ->
                attempts += flags
                if (flags == READ_WRITE_GRANT) throw SecurityException("write not granted")
            }

        assertEquals(listOf(READ_WRITE_GRANT, READ_GRANT), attempts)
        assertEquals(READ_GRANT, taken)
    }

    @Test
    fun `fails when even a read grant cannot be taken`() {
        val error =
            assertThrows(SecurityException::class.java) {
                takeTreeGrant { throw SecurityException("no grant") }
            }

        assertEquals("no grant", error.message)
    }

    @Test
    fun `only a grant that includes writing makes a folder one to write into`() {
        assertEquals(true, isWritable(READ_WRITE_GRANT))
        assertEquals(false, isWritable(READ_GRANT))
        assertEquals(false, isWritable(0))
    }

    @Test
    fun `releases only the read mode of a grant a picker persisted for reading`() {
        assertEquals(READ_GRANT, modesToRelease(READ_GRANT))
    }

    @Test
    fun `releases both modes of a grant persisted for reading and writing`() {
        assertEquals(READ_WRITE_GRANT, modesToRelease(READ_WRITE_GRANT))
    }

    @Test
    fun `releases nothing once no mode is held`() {
        assertEquals(0, modesToRelease(0))
    }
}
