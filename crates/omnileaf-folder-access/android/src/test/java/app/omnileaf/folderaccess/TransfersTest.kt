package app.omnileaf.folderaccess

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.EOFException
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

private const val MODIFIED_SECONDS = 1_700_000_000L
private const val WAIT_SECONDS = 10L

/** A document whose provider answers nothing for as long as it is told to be silent. */
private class ServedBytes(
    private val bytes: ByteArray,
    private val listedSize: Int = bytes.size,
) : ReadableDocument {
    @Volatile var silence: CountDownLatch? = null
    val asked = CountDownLatch(1)

    @Volatile var readsFail = false

    override fun stat() = DocumentStat(listedSize.toLong(), MODIFIED_SECONDS)

    override fun read(
        into: ByteArray,
        at: Int,
        length: Int,
        offset: Long,
    ): Int {
        asked.countDown()
        silence?.await()
        if (readsFail) return -1
        val count = minOf(length, bytes.size - offset.toInt()).coerceAtLeast(0)
        bytes.copyInto(into, at, offset.toInt(), offset.toInt() + count)
        return count
    }
}

/** Answers on threads of its own, as the helper process does. */
private class ThreadHelper : TransferHelper<ServedBytes> {
    var rests = 0

    override fun serve(document: ServedBytes): Exchange {
        val (ours, theirs) = exchangePair()
        Thread {
            theirs.use {
                try {
                    answerReads(document, it.answers, it.questions)
                } catch (_: IOException) {
                    Unit
                }
            }
        }.apply { isDaemon = true }.start()
        return ours
    }

    override fun rest() {
        rests += 1
    }
}

class TransfersTest {
    private val helper = ThreadHelper()
    private val transfers = Transfers(helper)
    private val bytes = ByteArray(READ_AT_ONCE * 2 + 100) { (it % 251).toByte() }
    private val beside = Executors.newCachedThreadPool()

    @After
    fun `ends every wait`() {
        beside.shutdownNow()
    }

    private fun <T> Future<T>.soon(): T = get(WAIT_SECONDS, TimeUnit.SECONDS)

    private fun failsSoon(step: () -> Unit) {
        val failure = beside.submit<Throwable?> { runCatching(step).exceptionOrNull() }.soon()
        assertTrue("$failure", failure is IOException)
    }

    /** Leaves a read unanswered for longer than anyone waits, and says how to have it answered after all. */
    private fun givenUp(): CountDownLatch {
        val silence = CountDownLatch(1)
        val document = ServedBytes(bytes).also { it.silence = silence }
        transfers.read(document).use { opened -> failsSoon { opened.read() } }
        return silence
    }

    @Test
    fun `reads a whole document piece by piece`() {
        val read = transfers.read(ServedBytes(bytes)).use { it.readBytes() }

        assertArrayEquals(bytes, read)
    }

    @Test
    fun `tells a document's size without reading it`() {
        val document = ServedBytes(bytes)

        assertEquals(bytes.size.toLong(), transfers.read(document).use { it.size })
        assertEquals(1, document.asked.count)
    }

    @Test
    fun `a document that ends before its size fails rather than ends`() {
        val opened = transfers.read(ServedBytes(bytes, listedSize = bytes.size + 1))

        assertThrows(EOFException::class.java) { opened.use { it.readBytes() } }
    }

    @Test
    fun `a read the provider refuses fails, and the next document is read`() {
        val refused = ServedBytes(bytes).also { it.readsFail = true }

        assertThrows(IOException::class.java) { transfers.read(refused).use { it.readBytes() } }

        assertArrayEquals(bytes, transfers.read(ServedBytes(bytes)).use { it.readBytes() })
    }

    @Test
    fun `nothing else is asked for until a read given up on is answered`() {
        val silence = givenUp()

        failsSoon { transfers.read(ServedBytes(bytes)) }
        silence.countDown()

        val read = beside.submit<ByteArray> { readOnceAnswered() }.soon()
        assertArrayEquals(bytes, read)
    }

    private fun readOnceAnswered(): ByteArray {
        while (true) {
            try {
                return transfers.read(ServedBytes(bytes)).use { it.readBytes() }
            } catch (_: IOException) {
                Thread.sleep(1)
            }
        }
    }

    @Test
    fun `a document opened while a read waits is refused once that read is given up on`() {
        val silent = ServedBytes(bytes).also { it.silence = CountDownLatch(1) }
        val opened = transfers.read(silent)
        val reading = beside.submit { runCatching { opened.read() } }
        silent.asked.await()

        failsSoon { transfers.read(ServedBytes(bytes)) }

        reading.soon()
    }

    @Test
    fun `lets its helper rest once the last document is closed`() {
        val first = transfers.read(ServedBytes(bytes))
        val second = transfers.read(ServedBytes(bytes))

        first.close()
        first.close()
        assertEquals(0, helper.rests)
        second.close()

        assertEquals(1, helper.rests)
    }
}
