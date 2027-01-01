package app.omnileaf.folderaccess

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataOutputStream
import java.io.EOFException
import java.io.FilterOutputStream
import java.io.IOException
import java.io.OutputStream
import java.time.Duration
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

private const val MODIFIED_SECONDS = 1_700_000_000L
private const val WAIT_SECONDS = 10L
private const val LARGE_MEGABYTES = 200
private const val ENDINGS = 200
private const val LETTING_GO_MS = 100L
private const val LONGER_THAN_ANY_WAIT_MS = 60_000
private const val SILENT_SHELF = "test.silent.documents"
private const val OTHER_SHELF = "test.other.documents"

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

        @Volatile var syncTakesMs = 0L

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
            Thread.sleep(syncTakesMs)
            if (syncFails) throw IOException("the provider cannot sync")
        }

        override fun close() = Unit
    }

    @Volatile var silence: CountDownLatch? = null
    val asked = CountDownLatch(1)

    @Volatile var readsFail = false

    @Volatile var isSizeSilent = false

    /** What holds up the helper as it lets go of the document. */
    @Volatile var holding: () -> Unit = {}

    @Volatile var isLetGo = false

    fun letGo() {
        holding()
        isLetGo = true
    }

    override fun stat(): DocumentStat {
        if (isSizeSilent) {
            asked.countDown()
            silence?.await()
        }
        return DocumentStat(listedSize.toLong(), MODIFIED_SECONDS)
    }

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
    private val longest: Duration,
) : Exchange by exchange {
    @Volatile var isClosed = false
    val limits = mutableListOf<Duration>()

    override fun <T> waitingUpTo(
        limit: Duration,
        step: () -> T,
    ): T {
        limits += limit
        return exchange.waitingUpTo(minOf(limit, longest), step)
    }

    override fun close() {
        isClosed = true
        exchange.close()
    }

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

/** Has the one answer a helper gives to a written document be [answer]. */
private class LastAnswer(
    answers: OutputStream,
    private val answer: Int,
) : FilterOutputStream(answers) {
    override fun write(
        bytes: ByteArray,
        offset: Int,
        length: Int,
    ) = DataOutputStream(out).writeInt(answer)
}

/** Answers on threads of its own, as the helper process does. */
private class ThreadHelper : TransferHelper<ServedBytes> {
    var rests = 0
    var patienceMs = GIVEN_UP_AFTER_MS
    val served: MutableList<Int> = Collections.synchronizedList(mutableListOf())
    val ended: MutableList<Int> = Collections.synchronizedList(mutableListOf())
    val exchanges: MutableList<Full> = Collections.synchronizedList(mutableListOf())

    /** What a document waits for before a process has it. */
    @Volatile var starting: CountDownLatch? = null
    val isStarting = CountDownLatch(1)
    var refusal: Exception? = null

    /** How many bytes it takes before it is full. */
    var room = Int.MAX_VALUE

    /** The longest wait there is, which a test that waits one out makes short. */
    var longest: Duration = transferLimit(0)

    /** What it says once a document is written. */
    var lastAnswer = 0

    /** Ends as soon as it has the document, as a killed process does. */
    var isGone = false

    override fun serve(
        process: Int,
        document: ServedBytes,
        work: HelperWork,
    ): Exchange {
        refusal?.let { throw it }
        served += process
        val start = starting
        isStarting.countDown()
        start?.await()
        val (ours, theirs) = exchangePair(patienceMs)
        Thread {
            theirs.use {
                if (isGone) return@Thread
                try {
                    if (work != HelperWork.READ) takeWrites(document.writing, it.answers, LastAnswer(it.questions, lastAnswer))
                    val held = if (work == HelperWork.READ) document else ServedBytes(document.writing.taken.toByteArray())
                    if (work != HelperWork.WRITE) answerReads(held, it.answers, it.questions)
                } catch (_: IOException) {
                    Unit
                }
                document.letGo()
            }
        }.apply { isDaemon = true }.start()
        return Full(ours, room, longest).also(exchanges::add)
    }

    override fun rest(process: Int) {
        rests += 1
    }

    override fun end(process: Int) {
        ended += process
    }
}

class TransfersTest {
    private val helper = ThreadHelper()
    private val transfers = Transfers(helper)
    private val helpers = ConcurrentHashMap<String, ThreadHelper>()
    private val apart = AppTransfers { app -> ThreadHelper().also { helpers[app] = it } }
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
                listOf<(ServedBytes) -> Closeable>({ transfers.read(it) }, transfers::write, transfers::writeToReadBack)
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
    fun `a sync may take as long as writing the document may`() {
        val document = ServedBytes().also { it.writing.syncTakesMs = GIVEN_UP_AFTER_MS * 2L }

        transfers.write(document).use { it.write(bytes) }

        assertEquals(listOf(lastAnswerLimit(bytes.size.toLong())), helper.exchanges.single().limits)
    }

    @Test
    fun `a document is written only when the helper says so`() {
        helper.lastAnswer = 1

        assertThrows(IOException::class.java) { transfers.write(ServedBytes()).use { it.write(bytes) } }
        assertThrows(IOException::class.java) { transfers.writeToReadBack(ServedBytes()).also { it.write(bytes) }.readBack() }

        assertEquals(List(2) { true } to 2, helper.exchanges.map { it.isClosed } to helper.rests)
    }

    @Test
    fun `the helper has let go of a document once it is closed`() {
        val uses =
            listOf<(ServedBytes) -> Unit>(
                { document -> transfers.read(document).close() },
                { document -> transfers.read(document).use { it.readBytes() } },
                { document -> transfers.write(document).use { it.write(bytes) } },
                { document -> transfers.writeToReadBack(document).readBack().use { it.readBytes() } },
            )
        val documents = uses.map { ServedBytes(bytes).also { it.holding = { Thread.sleep(LETTING_GO_MS) } } }

        val isLetGo = uses.zip(documents).map { (use, document) -> document.also(use).isLetGo }

        assertEquals(List(uses.size) { true }, isLetGo)
    }

    @Test
    fun `a document whose provider never lets go of it is given up on`() {
        val silence = CountDownLatch(1)
        val document = ServedBytes(bytes).also { it.holding = silence::await }

        val read = reading(document).soon().getOrThrow()

        assertArrayEquals(bytes, read)
        failsSoon { transfers.read(ServedBytes(bytes)) }
        silence.countDown()
        assertArrayEquals(bytes, beside.submit<ByteArray> { readOnceAnswered() }.soon())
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
        helper.longest = Duration.ofMillis(GIVEN_UP_AFTER_MS.toLong())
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

    /** Writes to the other app and reads what it wrote, all while the silent one still says nothing. */
    private fun assertOtherAppMoves() {
        val moved =
            beside.submit<ByteArray> {
                val written = apart.of(OTHER_SHELF).writeToReadBack(ServedBytes()).also { it.write(bytes) }
                written.readBack().use { it.readBytes() }
            }
        assertArrayEquals(bytes, moved.soon())
        val read = beside.submit<ByteArray> { apart.of(OTHER_SHELF).read(ServedBytes(bytes)).use { it.readBytes() } }
        assertArrayEquals(bytes, read.soon())
    }

    @Test
    fun `an app given up on keeps no document of another app waiting`() {
        val document = ServedBytes(bytes).also { it.silence = CountDownLatch(1) }
        apart.of(SILENT_SHELF).read(document).use { opened -> failsSoon { opened.read() } }

        assertOtherAppMoves()

        failsSoon { apart.of(SILENT_SHELF).read(ServedBytes(bytes)) }
        assertEquals(setOf(SILENT_SHELF, OTHER_SHELF), helpers.keys.toSet())
    }

    @Test
    fun `an app still waited for keeps no document of another app waiting`() {
        val document = ServedBytes(bytes).also { it.silence = CountDownLatch(1) }
        val silent = apart.of(SILENT_SHELF)
        helpers.getValue(SILENT_SHELF).patienceMs = LONGER_THAN_ANY_WAIT_MS
        val opened = silent.read(document)
        val reading = beside.submit<ByteArray> { opened.use { it.readBytes() } }
        document.asked.await()

        assertOtherAppMoves()

        assertFalse(reading.isDone)
        document.silence?.countDown()
        assertArrayEquals(bytes, reading.soon())
    }

    private fun silent(isSizeSilent: Boolean = false) =
        ServedBytes(bytes).also {
            it.silence = CountDownLatch(1)
            it.isSizeSilent = isSizeSilent
        }

    private fun reading(
        document: ServedBytes,
        ending: TransferEnding = TransferEnding(),
    ): Future<Result<ByteArray>> =
        beside.submit<Result<ByteArray>> { runCatching { transfers.read(document, ending).use { it.readBytes() } } }

    /** A read that has come as far as waiting for the answer of another. */
    private fun waitingBehindAnother(ending: TransferEnding = TransferEnding()): Future<Result<ByteArray>> {
        val runner = AtomicReference<Thread>()
        val read =
            beside.submit<Result<ByteArray>> {
                runner.set(Thread.currentThread())
                runCatching { transfers.read(ServedBytes(bytes), ending).use { it.readBytes() } }
            }
        while (runner.get()?.state != Thread.State.WAITING) assertFalse(read.isDone)
        return read
    }

    private fun assertEnded(reading: Future<Result<ByteArray>>) {
        val failure = reading.soon().exceptionOrNull()
        assertTrue("$failure", failure is IOException)
    }

    private fun assertReads() = assertArrayEquals(bytes, reading(ServedBytes(bytes)).soon().getOrThrow())

    @Test
    fun `a read that waits is ended at once and the next one starts in a process of its own`() {
        helper.patienceMs = LONGER_THAN_ANY_WAIT_MS
        for (isSizeSilent in listOf(true, false)) {
            val document = silent(isSizeSilent)
            val ending = TransferEnding()
            val read = reading(document, ending)
            document.asked.await()

            ending.endNow()

            assertEnded(read)
            assertTrue(helper.exchanges.last().isClosed)
            assertEquals(helper.served.last(), helper.ended.last())
            assertReads()
        }
        assertEquals(listOf(0, 1, 1, 2), helper.served)
        assertEquals(listOf(0, 1), helper.ended)
    }

    @Test
    fun `a read ended before its first answer is asked for frees its process too`() {
        val transfer = transfers.Transfer()
        transfer.begin { process -> helper.serve(process, silent(), HelperWork.READ) }

        transfer.endNow()

        assertTrue(helper.exchanges.single().isClosed)
        assertEquals(listOf(0), helper.ended)
        assertReads()
        assertEquals(listOf(0, 1), helper.served)
    }

    @Test
    fun `a read already given up on is ended too`() {
        val document = silent()
        val ending = TransferEnding()
        assertEnded(reading(document, ending))
        assertEquals(false, helper.exchanges.single().isClosed)

        ending.endNow()

        assertTrue(helper.exchanges.single().isClosed)
        assertEquals(listOf(0), helper.ended)
        assertReads()
    }

    @Test
    fun `a read ended before it began never asks a helper`() {
        val document = ServedBytes(bytes)
        val ending = TransferEnding().apply { endNow() }

        assertEnded(reading(document, ending))

        assertEquals(listOf("closed here"), document.steps)
        assertEquals(emptyList<Int>(), helper.served)
        assertReads()
    }

    @Test
    fun `a read ended as its helper starts holds up no other`() {
        val starting = CountDownLatch(1)
        helper.starting = starting
        val ending = TransferEnding()
        val read = reading(ServedBytes(bytes), ending)
        helper.isStarting.await()

        ending.endNow()

        helper.starting = null
        assertReads()
        assertEquals(emptyList<Int>(), helper.ended)
        starting.countDown()
        assertEnded(read)
        assertEquals(listOf(0), helper.ended)
        assertTrue(helper.exchanges.all { it.isClosed })
    }

    @Test
    fun `a read that waits for another's answer is ended without the other`() {
        helper.patienceMs = LONGER_THAN_ANY_WAIT_MS
        val document = silent()
        val other = reading(document)
        document.asked.await()
        val ending = TransferEnding()
        val waiting = waitingBehindAnother(ending)

        ending.endNow()

        assertEnded(waiting)
        document.silence?.countDown()
        assertArrayEquals(bytes, other.soon().getOrThrow())
        assertEquals(emptyList<Int>(), helper.ended)
    }

    @Test
    fun `ending a read frees those that wait behind it, whoever else is unanswered`() {
        helper.patienceMs = LONGER_THAN_ANY_WAIT_MS
        val (document, silentToo) = List(2) { silent() }
        val ending = TransferEnding()
        val opened = listOf(transfers.read(document, ending), transfers.read(silentToo))
        val (read, other) = opened.map { beside.submit<Result<ByteArray>> { runCatching { it.use { it.readBytes() } } } }
        listOf(document, silentToo).forEach { it.asked.await() }
        val waiting = waitingBehindAnother()

        ending.endNow()

        assertArrayEquals(bytes, waiting.soon().getOrThrow())
        assertEnded(read)
        silentToo.silence?.countDown()
        assertArrayEquals(bytes, other.soon().getOrThrow())
        assertEquals(listOf(0), helper.ended)
    }

    @Test
    fun `ending a read leaves a write in the same process to finish`() {
        helper.patienceMs = LONGER_THAN_ANY_WAIT_MS
        val written = ServedBytes()
        val output = transfers.write(written)
        val document = silent()
        val ending = TransferEnding()
        val read = reading(document, ending)
        document.asked.await()

        ending.endNow()

        assertEnded(read)
        assertReads()
        assertEquals(emptyList<Int>(), helper.ended)
        output.use { it.write(bytes) }
        assertArrayEquals(bytes, written.writing.taken.toByteArray())
        assertEquals(listOf(0), helper.ended)
    }

    @Test
    fun `a read that waits for its document to be let go of is ended at once`() {
        helper.patienceMs = LONGER_THAN_ANY_WAIT_MS
        val isHeld = CountDownLatch(1)
        val silence = CountDownLatch(1)
        val document = ServedBytes(bytes)
        document.holding = {
            isHeld.countDown()
            silence.await()
        }
        val ending = TransferEnding()
        val read = reading(document, ending)
        isHeld.await()

        ending.endNow()

        assertArrayEquals(bytes, read.soon().getOrThrow())
        assertReads()
        assertEquals(listOf(0, 1) to listOf(0), helper.served to helper.ended)
    }

    @Test
    fun `ending a read nobody waits in keeps its helper`() {
        val ending = TransferEnding()
        val opened = transfers.read(ServedBytes(bytes), ending)

        ending.endNow()

        assertThrows(IOException::class.java) { opened.read() }
        assertTrue(helper.exchanges.single().isClosed)
        assertReads()
        assertEquals(listOf(0, 0) to emptyList<Int>(), helper.served to helper.ended)
    }

    @Test
    fun `ending a read that is over changes nothing`() {
        val ending = TransferEnding()
        transfers.read(ServedBytes(bytes), ending).use { it.readBytes() }

        repeat(2) { ending.endNow() }

        assertReads()
        assertEquals(listOf(0, 0) to emptyList<Int>(), helper.served to helper.ended)
    }

    @Test
    fun `a read ended at any moment leaves the next one free`() {
        helper.patienceMs = LONGER_THAN_ANY_WAIT_MS
        repeat(ENDINGS) { turn ->
            val ending = TransferEnding()
            val read = reading(ServedBytes(bytes), ending)
            repeat(turn * turn) { Thread.onSpinWait() }

            ending.endNow()

            assertReads()
            read.soon().onSuccess { assertArrayEquals(bytes, it) }.onFailure { assertTrue("$it", it is IOException) }
        }
        assertTrue(helper.exchanges.all { it.isClosed })
        assertEquals(helper.served.last(), helper.ended.size)
    }
}
