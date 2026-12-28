package app.omnileaf.folderaccess

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

private const val REFUSED = -5
private const val MODIFIED_SECONDS = 1_700_000_000L

private class HeldDocument(
    private val bytes: ByteArray,
    private val mostAtOnce: Int = bytes.size,
    private val isRefused: Boolean = false,
) : ReadableDocument {
    override fun stat() = DocumentStat(bytes.size.toLong(), MODIFIED_SECONDS)

    override fun read(
        into: ByteArray,
        at: Int,
        length: Int,
        offset: Long,
    ): Int {
        if (isRefused) return REFUSED
        val count = minOf(length, mostAtOnce, bytes.size - offset.toInt()).coerceAtLeast(0)
        bytes.copyInto(into, at, offset.toInt(), offset.toInt() + count)
        return count
    }
}

class DocumentReadsTest {
    @Test
    fun `closes the document before the socket that tells the app so`() {
        val steps = mutableListOf<String>()

        holding({ steps += "document closed" }, { steps += "socket closed" }) { steps += "answered" }

        assertEquals(listOf("answered", "document closed", "socket closed"), steps)
    }

    private val bytes = ByteArray(READ_AT_ONCE + 100) { it.toByte() }

    private fun question(
        offset: Long,
        length: Int,
    ): ByteArray =
        ByteBuffer
            .allocate(Long.SIZE_BYTES + Int.SIZE_BYTES)
            .putLong(offset)
            .putInt(length)
            .array()

    private fun answersOf(
        document: ReadableDocument,
        vararg questions: ByteArray,
    ): ByteBuffer {
        val answers = ByteArrayOutputStream()
        answerReads(document, ByteArrayInputStream(questions.fold(ByteArray(0), ByteArray::plus)), answers)
        val answered = ByteBuffer.wrap(answers.toByteArray())
        assertEquals(0, answered.getInt())
        assertEquals(bytes.size.toLong(), answered.getLong())
        assertEquals(MODIFIED_SECONDS, answered.getLong())
        return answered
    }

    private fun ByteBuffer.bytes(count: Int) = ByteArray(count).also { get(it) }

    @Test
    fun `answers each question with the bytes at its offset`() {
        val answers = answersOf(HeldDocument(bytes), question(20, 3), question(0, 2))

        assertEquals(3, answers.getInt())
        assertArrayEquals(bytes.copyOfRange(20, 23), answers.bytes(3))
        assertEquals(2, answers.getInt())
        assertArrayEquals(bytes.copyOfRange(0, 2), answers.bytes(2))
        assertEquals(0, answers.remaining())
    }

    @Test
    fun `passes a short read on as it is`() {
        val answers = answersOf(HeldDocument(bytes, mostAtOnce = 4), question(0, 10))

        assertEquals(4, answers.getInt())
        assertEquals(4, answers.remaining())
    }

    @Test
    fun `answers nothing past the end`() {
        val answers = answersOf(HeldDocument(bytes), question(bytes.size.toLong(), 10))

        assertEquals(0, answers.getInt())
        assertEquals(0, answers.remaining())
    }

    @Test
    fun `passes a refused read on without bytes and keeps answering`() {
        val answers = answersOf(HeldDocument(bytes, isRefused = true), question(0, 10), question(5, 10))

        assertEquals(REFUSED, answers.getInt())
        assertEquals(REFUSED, answers.getInt())
        assertEquals(0, answers.remaining())
    }

    @Test
    fun `reads no more at once than it has room for`() {
        val answers = answersOf(HeldDocument(bytes), question(0, Int.MAX_VALUE), question(0, -1))

        assertEquals(READ_AT_ONCE, answers.getInt())
        assertArrayEquals(bytes.copyOf(READ_AT_ONCE), answers.bytes(READ_AT_ONCE))
        assertEquals(0, answers.getInt())
        assertEquals(0, answers.remaining())
    }
}
