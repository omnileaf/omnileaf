package app.omnileaf.folderaccess

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.FilterOutputStream
import java.io.IOException
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

private const val MODIFIED_SECONDS = 1_700_000_000L
private const val WAIT_SECONDS = 10L
private const val LARGE_MEGABYTES = 200

/** A document whose provider answers nothing for as long as it is told to be silent. */
private class ServedBytes(
    private val bytes: ByteArray = ByteArray(0),
    private val listedSize: Int = bytes.size,
) : ReadableDocument,
    Closeable {
    val writing = Writing()

    /** What the app's own copy of the document and the helper do with it, in turn. */
    val steps: MutableList<String> = Collections.synchronizedList(mutableListOf())

    override fun close() {
        steps += "closed here"
    }

    inner class Writing : WritableDocument {
        val taken = ByteArrayOutputStream()
        var count = 0L
        var isKept = true

        @Volatile var syncFails = false

        override fun write(
            from: ByteArray,
            count: Int,
        ) {
            asked.countDown()
            silence?.await()
            steps += "write"
            this.count += count
            if (isKept) taken.write(from, 0, count)
        }

        override fun sync() {
            if (syncFails) throw IOException("the provider cannot sync")
        }

        override fun close() = Unit
    }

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

/** Takes no more than [room] bytes, as a socket whose reader is stuck does. */
private class Full(
    private val exchange: Exchange,
    private var room: Int,
) : Exchange by exchange {
    override val questions =
        object : FilterOutputStream(exchange.questions) {
            override fun write(
                bytes: ByteArray,
                offset: Int,
                length: Int,
            ) {
                room -= length
                if (room < 0) throw IOException("nothing more was taken")
                out.write(bytes, offset, length)
            }
        }
}

/** Answers on threads of its own, as the helper process does. */
private class ThreadHelper : TransferHelper<ServedBytes> {
    var rests = 0
    var refusal: Exception? = null

    /** How many bytes it takes before it is full. */
    var room = Int.MAX_VALUE

    /** Ends as soon as it has the document, as a killed process does. */
    var isGone = false

    override fun serve(
        document: ServedBytes,
        work: HelperWork,
    ): Exchange {
        refusal?.let { throw it }
        val (ours, theirs) = exchangePair()
        Thread {
            theirs.use {
                if (isGone) return@Thread
                try {
                    if (work != HelperWork.READ) takeWrites(document.writing, it.answers, it.questions)
                    val held = if (work == HelperWork.READ) document else ServedBytes(document.writing.taken.toByteArray())
                    if (work != HelperWork.WRITE) answerReads(held, it.answers, it.questions)
                } catch (_: IOException) {
                    Unit
                }
            }
        }.apply { isDaemon = true }.start()
        return Full(ours, room)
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
    fun `writes a whole document piece by piece`() {
        val document = ServedBytes()

        transfers.write(document).use { output -> bytes.inputStream().copyTo(output) }

        assertArrayEquals(bytes, document.writing.taken.toByteArray())
    }

    @Test
    fun `closes the app's own copy before anything is written`() {
        val document = ServedBytes()

        transfers.write(document).use { it.write(bytes) }

        assertEquals(listOf("closed here", "write"), document.steps.distinct())
    }

    @Test
    fun `closes the app's own copy when it cannot be handed over`() {
        for (refusal in listOf(IOException("no helper started"), IllegalStateException("the hand-over was refused"))) {
            helper.refusal = refusal
            val documents = List(3) { ServedBytes() }

            val failures =
                listOf<(ServedBytes) -> Closeable>(transfers::read, transfers::write, transfers::writeToReadBack)
                    .zip(documents)
                    .map { (begin, document) -> runCatching { begin(document) }.exceptionOrNull() }

            assertEquals(List(3) { refusal }, failures)
            assertEquals(List(3) { listOf("closed here") }, documents.map { it.steps })
        }
        assertEquals(6, helper.rests)
    }

    @Test
    fun `closes the app's own copy when the helper is gone or stuck`() {
        helper.isGone = true
        val gone = ServedBytes()
        assertThrows(IOException::class.java) { transfers.write(gone).use { it.write(bytes) } }
        helper.isGone = false
        val silence = givenUp()
        val refused = ServedBytes()

        failsSoon { transfers.write(refused) }

        assertEquals(listOf("closed here"), gone.steps)
        assertEquals(listOf("closed here"), refused.steps)
        silence.countDown()
    }

    @Test
    fun `a document that could not be synced fails as it is closed`() {
        val document = ServedBytes().also { it.writing.syncFails = true }
        val output = transfers.write(document)
        output.write(bytes)

        assertThrows(IOException::class.java) { output.close() }
    }

    @Test
    fun `reads a document back once it is written`() {
        val read =
            transfers
                .writeToReadBack(ServedBytes())
                .also { it.write(bytes) }
                .readBack()
                .use { it.readBytes() }

        assertArrayEquals(bytes, read)
    }

    @Test
    fun `has nothing to read back of a document that could not be synced`() {
        val document = ServedBytes().also { it.writing.syncFails = true }
        val output = transfers.writeToReadBack(document)
        output.write(bytes)

        assertThrows(IOException::class.java) { output.readBack() }
    }

    @Test
    fun `nothing else is asked for until a write given up on is answered`() {
        val silence = CountDownLatch(1)
        val document = ServedBytes().also { it.silence = silence }
        failsSoon { transfers.write(document).use { it.write(bytes) } }

        failsSoon { transfers.read(ServedBytes(bytes)) }
        silence.countDown()

        assertArrayEquals(bytes, beside.submit<ByteArray> { readOnceAnswered() }.soon())
    }

    @Test
    fun `a write given up on before all of it was sent ends once it is answered`() {
        val silence = CountDownLatch(1)
        val document = ServedBytes().also { it.silence = silence }
        helper.room = READ_AT_ONCE + Int.SIZE_BYTES
        failsSoon { transfers.write(document).use { it.write(bytes) } }
        helper.room = Int.MAX_VALUE

        failsSoon { transfers.read(ServedBytes(bytes)) }
        silence.countDown()

        assertArrayEquals(bytes, beside.submit<ByteArray> { readOnceAnswered() }.soon())
    }

    @Test
    fun `moves far more than it ever holds`() {
        val document = ServedBytes().also { it.writing.isKept = false }
        val piece = ByteArray(1024 * 1024)

        transfers.write(document).use { output -> repeat(LARGE_MEGABYTES) { output.write(piece) } }

        assertEquals(LARGE_MEGABYTES * piece.size.toLong(), document.writing.count)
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
