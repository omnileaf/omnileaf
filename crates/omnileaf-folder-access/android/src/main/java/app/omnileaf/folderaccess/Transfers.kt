package app.omnileaf.folderaccess

import java.io.Closeable
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.time.Duration
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

private const val BYTE = 0xff

/** What a helper answers once a document is written, synced and closed. */
internal const val WRITTEN = 0

/** The app's end of a socket whose other end is a helper, where a wait that lasts too long fails. */
internal interface Exchange : Closeable {
    val questions: OutputStream
    val answers: InputStream

    /** Whether an answer is there to be read, or the helper is done with the document. */
    fun hasSpoken(): Boolean

    /** Has every wait within [step] last up to [limit]. */
    fun <T> waitingUpTo(
        limit: Duration,
        step: () -> T,
    ): T

    /** Has the helper let go of the document once it can, while its end can still be heard. */
    fun stopAsking()

    /** Ends whatever either end waits for, from any thread, without closing this one. */
    fun hangUp()
}

/** Hands documents to numbered processes that can stay stuck in one without holding up the app. */
internal interface TransferHelper<in D> {
    fun serve(
        process: Int,
        document: D,
        work: HelperWork,
    ): Exchange

    /** Called whenever no document handed to the process is in use any more. */
    fun rest(process: Int)

    /** Ends a process that no document will be handed to again. */
    fun end(process: Int)
}

/** Ends the one transfer it is given to, whether that has begun or not. */
public class TransferEnding {
    private var isAskedFor = false
    private var end: () -> Unit = {}

    /** Can be called from any thread, and keeps no later transfer waiting for this one's provider. */
    public fun endNow() {
        synchronized(this) {
            isAskedFor = true
            end
        }()
    }

    internal fun onceAskedFor(end: () -> Unit) {
        val isLate =
            synchronized(this) {
                this.end = end
                isAskedFor
            }
        if (isLate) end()
    }
}

/** Moves documents through a helper process, one step at a time each, and asks nothing new of one a provider leaves stuck. */
internal class Transfers<in D : Closeable>(
    private val helper: TransferHelper<D>,
) {
    private class Process(
        val number: Int,
    ) {
        val waits = mutableSetOf<Wait>()
        val stuck = mutableListOf<Exchange>()
        var open = 0
    }

    private class Wait(
        val process: Process,
        val exchange: Exchange,
    )

    private val lock = ReentrantLock()
    private val changed = lock.newCondition()
    private var current = Process(0)

    fun read(
        document: D,
        ending: TransferEnding = TransferEnding(),
    ): ServedInput = ServedInput(begin(document, HelperWork.READ, ending))

    fun write(document: D): ServedOutput = ServedOutput(begin(document, HelperWork.WRITE))

    fun writeToReadBack(document: D): ServedOutput = ServedOutput(begin(document, HelperWork.WRITE_AND_READ_BACK))

    /** Closes the app's own copy before the helper is asked for anything, since closing waits for any stuck write of the document. */
    private fun begin(
        document: D,
        work: HelperWork,
        ending: TransferEnding = TransferEnding(),
    ): Transfer =
        document.use {
            Transfer().also { transfer ->
                ending.onceAskedFor(transfer::endNow)
                transfer.begin { process -> helper.serve(process, it, work) }
            }
        }

    /** Has every later transfer go to a new process, and ends this one once no other transfer uses it. */
    private fun retire(process: Process) {
        if (process !== current) return
        current = Process(process.number + 1)
        process.waits.clear()
        changed.signalAll()
        if (process.open == 0) end(process)
    }

    private fun leave(process: Process) {
        process.open -= 1
        if (process.open > 0) return
        if (process === current) helper.rest(process.number) else end(process)
    }

    private fun end(process: Process) {
        process.stuck.forEach(Exchange::close)
        process.stuck.clear()
        helper.end(process.number)
    }

    private fun overAlready(): Nothing = throw IOException("this transfer has ended")

    inner class Transfer : Closeable {
        private var process: Process? = null
        private var exchange: Exchange? = null
        private var isAsking = false

        /** False from the start, as a helper opens the document before it is asked anything. */
        private var hasAnswered = false
        private var isOver = false

        fun begin(serve: (process: Int) -> Exchange) {
            val process = lock.withLock { joined() }
            var served: Exchange? = null
            try {
                served = serve(process.number)
            } finally {
                lock.withLock {
                    exchange = served
                    if (served == null || isOver) letGo()
                }
            }
            lock.withLock { if (isOver) overAlready() }
        }

        /** Waits first for the answers others wait for, as one of them may turn out never to come. */
        private fun joined(): Process {
            val (before, waits) = current.let { it to it.waits.toList() }
            while (!isOver && waits.any(before.waits::contains)) changed.await()
            if (isOver) overAlready()
            val process = current
            process.stuck.filter(Exchange::hasSpoken).forEach {
                process.stuck -= it
                it.close()
            }
            if (process.stuck.isNotEmpty()) throw IOException("an earlier transfer is still unanswered")
            process.open += 1
            this.process = process
            return process
        }

        /** Ends the transfer when the answer fails, since one that came late would be taken for the next. */
        fun <T> answered(ask: (Exchange) -> T): T = heard(lock.withLock { asking() ?: overAlready() }, ask)

        /** Nothing while another answer is waited for, which this one would be taken for. */
        private fun asking(): Wait? {
            val (process, exchange) = (process ?: return null) to (exchange ?: return null)
            if (isOver || isAsking) return null
            isAsking = true
            return Wait(process, exchange).also(process.waits::add)
        }

        private fun <T> heard(
            wait: Wait,
            ask: (Exchange) -> T,
        ): T {
            var isAnswered = false
            try {
                return ask(wait.exchange).also { isAnswered = true }
            } finally {
                lock.withLock {
                    wait.process.waits -= wait
                    changed.signalAll()
                    isAsking = false
                    hasAnswered = hasAnswered || isAnswered
                    if (isOver) {
                        letGo()
                    } else if (!isAnswered) {
                        giveUp(wait.process, wait.exchange)
                    }
                }
            }
        }

        private fun giveUp(
            process: Process,
            exchange: Exchange,
        ) {
            isOver = true
            if (exchange.hasSpoken()) return letGo()
            exchange.stopAsking()
            process.stuck += exchange
            leave(process)
        }

        /** Ends the process too unless it only waits to be asked, since nothing else frees it from a silent provider. */
        fun endNow() =
            lock.withLock {
                val isIdle = !isOver && !isAsking && hasAnswered
                val isLeftStuck = exchange in process?.stuck.orEmpty()
                if (!isIdle && (!isOver || isLeftStuck)) process?.let(::retire)
                stop()
                changed.signalAll()
            }

        /** Waits until the helper has let go of the document, which can then be renamed or opened again, unless an answer is waited for. */
        override fun close() {
            val wait = lock.withLock { asking() }
            try {
                wait?.let { heard(it, Exchange::end) }
            } catch (_: IOException) {
                return
            } finally {
                lock.withLock { stop() }
            }
        }

        /** Leaves the closing to whoever waits for an answer, who would otherwise read from a socket that is no longer this one. */
        private fun stop() {
            if (isOver) return
            isOver = true
            if (isAsking) {
                exchange?.hangUp()
            } else if (exchange != null) {
                letGo()
            }
        }

        private fun letGo() {
            isOver = true
            exchange?.close()
            process?.let(::leave)
        }
    }
}

/** The helper closes its end of the socket only once it has closed the document. */
private fun Exchange.end() {
    stopAsking()
    if (answers.read() >= 0) throw IOException("the helper answered what it was not asked")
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
    private var sent = 0L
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
        sent += held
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

    /** Waits for the helper's only answer, which never comes when the document could not be written, for almost as long as it may take. */
    private fun finish() {
        flush()
        val answer =
            transfer.answered { exchange ->
                exchange.send(piece, 0)
                exchange.waitingUpTo(lastAnswerLimit(sent)) { DataInputStream(exchange.answers).readInt() }
            }
        if (answer == WRITTEN) return
        transfer.close()
        throw IOException("the helper answered that the document was not written")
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
