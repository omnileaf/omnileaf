package app.omnileaf.folderaccess

import android.content.Context
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.system.StructPollfd
import android.system.StructTimeval
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import java.io.FileDescriptor
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.time.Duration

/** Where Android mounts the files whose reads and writes the app that opened them answers one by one. */
private const val SERVED_UNDER = "/mnt/appfuse/"
private val ANSWER_LIMIT = transferLimit(0)

/**
 * The documents that providers answer piece by piece, moved in a process of its own for each provider, named by its
 * authority, which can stay stuck when that one falls silent. None of them reads books, so neither holds up the other.
 */
public class ServedDocuments private constructor(
    helpers: DocumentHelpers,
) {
    private val transfers = AppTransfers { provider -> IsolatedTransfers(provider, helpers) }

    /** Tells from the descriptor's link alone, since asking the file itself anything would already wait for its provider. */
    public fun isServed(document: ParcelFileDescriptor): Boolean = Os.readlink("/proc/self/fd/${document.fd}").startsWith(SERVED_UNDER)

    /** Takes the document over, as each of these does; [ending] can end this read alone, even while it is being opened. */
    public fun read(
        provider: String,
        document: ParcelFileDescriptor,
        ending: TransferEnding = TransferEnding(),
    ): ServedInput = transfers.of(provider).read(document, ending)

    public fun write(
        provider: String,
        document: ParcelFileDescriptor,
    ): ServedOutput = transfers.of(provider).write(document)

    /** Writes a document opened for reading too, which can then be read back. */
    public fun writeToReadBack(
        provider: String,
        document: ParcelFileDescriptor,
    ): ServedOutput = transfers.of(provider).writeToReadBack(document)

    public companion object {
        @Volatile private var shared: ServedDocuments? = null

        /** One for the whole app, so a stuck transfer is still known of once whoever asked for it has gone. */
        public fun of(context: Context): ServedDocuments =
            shared ?: synchronized(this) { shared ?: ServedDocuments(helpersOf(context.applicationContext)).also { shared = it } }
    }
}

private fun helpersOf(app: Context) = DocumentHelpers(CoroutineScope(SupervisorJob() + Dispatchers.IO)) { IsolatedHelper(app).start() }

private class IsolatedTransfers(
    private val provider: String,
    private val helpers: DocumentHelpers,
) : TransferHelper<ParcelFileDescriptor> {
    override fun serve(
        process: Int,
        document: ParcelFileDescriptor,
        work: HelperWork,
    ): Exchange {
        val (ours, theirs) = ParcelFileDescriptor.createSocketPair()
        return handOver(ours, theirs, { helpers.serve(name(process), document.fd, it.fd, work) }, ::SocketExchange)
    }

    override fun rest(process: Int) = helpers.dismiss(name(process))

    override fun end(process: Int) = helpers.end(name(process))

    private fun name(process: Int) = "$provider $process"
}

private class SocketExchange(
    private val socket: ParcelFileDescriptor,
) : Exchange {
    private val end: FileDescriptor = socket.fileDescriptor

    init {
        limitWaits(ANSWER_LIMIT)
    }

    override val questions: OutputStream = LimitedOutput(end)
    override val answers: InputStream = LimitedInput(end)

    override fun hasSpoken(): Boolean {
        val heard =
            StructPollfd().apply {
                fd = end
                events = OsConstants.POLLIN.toShort()
            }
        return Os.poll(arrayOf(heard), 0) > 0
    }

    override fun <T> waitingUpTo(
        limit: Duration,
        step: () -> T,
    ): T {
        limitWaits(limit)
        return try {
            step()
        } finally {
            limitWaits(ANSWER_LIMIT)
        }
    }

    private fun limitWaits(limit: Duration) {
        for (wait in intArrayOf(OsConstants.SO_RCVTIMEO, OsConstants.SO_SNDTIMEO)) {
            Os.setsockoptTimeval(end, OsConstants.SOL_SOCKET, wait, StructTimeval.fromMillis(limit.toMillis()))
        }
    }

    override fun stopAsking() = Os.shutdown(end, OsConstants.SHUT_WR)

    override fun hangUp() = Os.shutdown(end, OsConstants.SHUT_RDWR)

    override fun close() = socket.close()
}

/** `FileInputStream` answers a wait that lasted too long as a read of nothing, which its callers would repeat for good. */
private class LimitedInput(
    private val socket: FileDescriptor,
) : InputStream() {
    override fun read(): Int = ByteArray(1).let { if (read(it, 0, 1) < 0) -1 else it[0].toUByte().toInt() }

    override fun read(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        if (length == 0) return 0
        val count = withinLimit { Os.read(socket, buffer, offset, length) }
        return if (count == 0) -1 else count
    }
}

private class LimitedOutput(
    private val socket: FileDescriptor,
) : OutputStream() {
    override fun write(value: Int) = write(byteArrayOf(value.toByte()), 0, 1)

    override fun write(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ) {
        var sent = 0
        while (sent < length) sent += withinLimit { Os.write(socket, buffer, offset + sent, length - sent) }
    }
}

private inline fun withinLimit(step: () -> Int): Int =
    try {
        step()
    } catch (error: ErrnoException) {
        throw IOException(error)
    }
