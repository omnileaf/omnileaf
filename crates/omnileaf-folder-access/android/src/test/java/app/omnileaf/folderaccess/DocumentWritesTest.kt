package app.omnileaf.folderaccess

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.IOException

private const val WROTE = "wrote"
private const val SYNCED = "synced"
private const val CLOSED = "closed"

/** Takes what is written, or fails at the step named. */
private class TakenBytes(
    private val failsAt: String? = null,
) : WritableDocument {
    val bytes = ByteArrayOutputStream()
    val steps = mutableListOf<String>()

    override fun write(
        from: ByteArray,
        count: Int,
    ) {
        step(WROTE)
        bytes.write(from, 0, count)
    }

    override fun sync() = step(SYNCED)

    override fun close() = step(CLOSED)

    private fun step(name: String) {
        if (name == failsAt) throw IOException("the provider failed")
        steps += name
    }
}

class DocumentWritesTest {
    private val answers = ByteArrayOutputStream()
    private val first = byteArrayOf(1, 2, 3)
    private val second = byteArrayOf(4, 5)

    private fun sent(
        vararg pieces: ByteArray,
        isWhole: Boolean = true,
    ): ByteArray {
        val sent = ByteArrayOutputStream()
        DataOutputStream(sent).run {
            for (piece in pieces) {
                writeInt(piece.size)
                write(piece)
            }
            if (isWhole) writeInt(0)
        }
        return sent.toByteArray()
    }

    @Test
    fun `answers that a document is written once it was synced and closed`() {
        val document = TakenBytes()

        takeWrites(document, sent(first, second).inputStream(), answers)

        assertArrayEquals(first + second, document.bytes.toByteArray())
        assertEquals(listOf(WROTE, WROTE, SYNCED, CLOSED), document.steps)
        assertArrayEquals(ByteArray(Int.SIZE_BYTES), answers.toByteArray())
    }

    @Test
    fun `answers nothing when a write, the sync or the closing fails`() {
        for (step in listOf(WROTE, SYNCED, CLOSED)) {
            assertThrows(step, IOException::class.java) { takeWrites(TakenBytes(failsAt = step), sent(first).inputStream(), answers) }
        }

        assertEquals(0, answers.size())
    }

    @Test
    fun `neither syncs nor answers for a document whose sender stopped half way`() {
        val document = TakenBytes()

        assertThrows(EOFException::class.java) { takeWrites(document, sent(first, isWhole = false).inputStream(), answers) }

        assertEquals(listOf(WROTE), document.steps)
        assertEquals(0, answers.size())
    }

    @Test
    fun `refuses a piece larger than it has room for`() {
        val pieces = ByteArrayOutputStream()
        DataOutputStream(pieces).writeInt(READ_AT_ONCE + 1)

        assertThrows(IOException::class.java) { takeWrites(TakenBytes(), pieces.toByteArray().inputStream(), answers) }
    }

    @Test
    fun `writes on after a short write and fails when nothing more is taken`() {
        val taken = mutableListOf<Int>()
        writeWhole(count = 5) { from, left ->
            taken += from
            minOf(left, 2)
        }

        assertEquals(listOf(0, 2, 4), taken)
        assertThrows(IOException::class.java) { writeWhole(count = 5) { _, _ -> 0 } }
    }
}
