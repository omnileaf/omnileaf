package app.omnileaf.folderaccess

import java.io.Closeable
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.CountDownLatch

private const val BYTE = 0xff

/** The app's end of a socket whose other end is a helper, where a wait that lasts too long fails. */
internal interface Exchange : Closeable {
    val questions: OutputStream
    val answers: InputStream

    /** Whether an answer is there to be read, or the helper is done with the document. */
    fun hasSpoken(): Boolean

    /** Has the helper let go of the document once it can, while its end can still be heard. */
    fun stopAsking()
}

/** Hands documents to a process that can stay stuck in one without holding up the app. */
internal interface TransferHelper<in D> {
    fun serve(
        document: D,
        work: HelperWork,
    ): Exchange

    /** Called whenever no document handed over is in use any more. */
    fun rest()
}

/** Moves documents through a helper, one step at a time each, and asks nothing new of it while a provider leaves it stuck. */
internal class Transfers<in D : Closeable>(
    private val helper: TransferHelper<D>,
) {
    private val waits = mutableSetOf<CountDownLatch>()
    private val stuck = mutableListOf<Exchange>()
    private var open = 0

    fun read(document: D): ServedInput = ServedInput(begin(document, HelperWork.READ))

    fun write(document: D): ServedOutput = ServedOutput(begin(document, HelperWork.WRITE))

    fun writeToReadBack(document: D): ServedOutput = ServedOutput(begin(document, HelperWork.WRITE_AND_READ_BACK))

    /**
     * Closes the app's own copy before the helper is asked for anything, since closing a document waits for any write of
     * it that is stuck. It first waits for the answers others wait for, as one of them may turn out never to come.
     */
    private fun begin(
        document: D,
        work: HelperWork,
    ): Transfer = document.use { begin { helper.serve(it, work) } }

    private fun begin(serve: () -> Exchange): Transfer {
        synchronized(this) { waits.toList() }.forEach(CountDownLatch::await)
        synchronized(this) {
            stuck.filter(Exchange::hasSpoken).forEach {
                stuck -= it
                it.close()
            }
            if (stuck.isNotEmpty()) throw IOException("an earlier transfer is still unanswered")
            open += 1
        }
        var transfer: Transfer? = null
        try {
            return Transfer(serve()).also { transfer = it }
        } finally {
            if (transfer == null) ended()
        }
    }

    private fun ended() {
        val isLast =
            synchronized(this) {
                open -= 1
                open == 0
            }
        if (isLast) helper.rest()
    }

    inner class Transfer(
        private val exchange: Exchange,
    ) : Closeable {
        private var isOver = false

        /** Ends the transfer when the answer fails, since one that came late would be taken for the next. */
        fun <T> answered(ask: (Exchange) -> T): T {
            if (isOver) throw IOException("this transfer has ended")
            val wait = CountDownLatch(1)
            synchronized(this@Transfers) { waits += wait }
            try {
                return ask(exchange)
            } catch (error: IOException) {
                giveUp()
                throw error
            } finally {
                synchronized(this@Transfers) { waits -= wait }
                wait.countDown()
            }
        }

        private fun giveUp() {
            val isStuck = !exchange.hasSpoken()
            if (isStuck) {
                exchange.stopAsking()
                synchronized(this@Transfers) { stuck += exchange }
            }
            end(isStuck)
        }

        override fun close() = end(isStuck = false)

        private fun end(isStuck: Boolean) {
            if (isOver) return
            isOver = true
            if (!isStuck) exchange.close()
            ended()
        }
    }
}

private fun Exchange.opening(): Long {
    val answers = DataInputStream(answers)
    if (answers.readInt() != 0) throw IOException("the document could not be opened")
    return answers.readLong().also { answers.readLong() }
}

/** Reads a document through a helper as much at a time as it answers at once. */
public class ServedInput internal constructor(
    private val transfer: Transfers<*>.Transfer,
) : InputStream() {
    public val size: Long = transfer.answered { it.opening() }
    private val block = ByteArray(READ_AT_ONCE)
    private var held = 0
    private var taken = 0
    private var offset = 0L

    override fun read(): Int = if (fill()) block[taken++].toInt() and BYTE else -1

    override fun read(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        if (length == 0) return 0
        if (!fill()) return -1
        val count = minOf(length, held - taken)
        block.copyInto(buffer, offset, taken, taken + count)
        taken += count
        return count
    }

    override fun close(): Unit = transfer.close()

    /** False at the document's end. */
    private fun fill(): Boolean {
        if (taken < held) return true
        val count = transfer.answered { it.piece(offset, block) }
        if (count < 0) fail(IOException("the document's provider refused a read"))
        if (count == 0 && offset < size) fail(EOFException("the document ended before its size"))
        offset += count
        taken = 0
        held = count
        return count > 0
    }

    private fun fail(error: IOException): Nothing {
        transfer.close()
        throw error
    }
}

private fun Exchange.piece(
    offset: Long,
    into: ByteArray,
): Int {
    DataOutputStream(questions).run {
        writeLong(offset)
        writeInt(into.size)
        flush()
    }
    val answers = DataInputStream(answers)
    val count = answers.readInt()
    if (count > into.size) throw IOException("more bytes came than were asked for")
    if (count > 0) answers.readFully(into, 0, count)
    return count
}

/** Writes a document through a helper, and closes without failing only once the helper answered that all of it was written. */
public class ServedOutput internal constructor(
    private val transfer: Transfers<*>.Transfer,
) : OutputStream() {
    private val piece = ByteArray(READ_AT_ONCE)
    private var held = 0
    private var isClosed = false

    override fun write(value: Int): Unit = write(byteArrayOf(value.toByte()), 0, 1)

    override fun write(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ) {
        var taken = 0
        while (taken < length) {
            if (held == piece.size) flush()
            val count = minOf(length - taken, piece.size - held)
            buffer.copyInto(piece, held, offset + taken, offset + taken + count)
            held += count
            taken += count
        }
    }

    override fun flush() {
        if (held == 0) return
        transfer.answered { it.send(piece, held) }
        held = 0
    }

    override fun close() {
        if (isClosed) return
        isClosed = true
        transfer.use { finish() }
    }

    /** Takes the document over once it is written, to be read through the opening it was written through. */
    public fun readBack(): ServedInput {
        isClosed = true
        finish()
        return ServedInput(transfer)
    }

    /** Waits for the helper's only answer, which never comes when the document could not be written. */
    private fun finish() {
        flush()
        transfer.answered {
            it.send(piece, 0)
            DataInputStream(it.answers).readInt()
        }
    }
}

private fun Exchange.send(
    piece: ByteArray,
    count: Int,
) = DataOutputStream(questions).run {
    writeInt(count)
    write(piece, 0, count)
    flush()
}
