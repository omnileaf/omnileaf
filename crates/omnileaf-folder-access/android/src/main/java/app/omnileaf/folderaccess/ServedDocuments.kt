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
import kotlinx.coroutines.runBlocking
import java.io.FileDescriptor
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** Where Android mounts the files whose reads and writes the app that opened them answers one by one. */
private const val SERVED_UNDER = "/mnt/appfuse/"
private const val ONLY_HELPER = "backups"
private const val ANSWER_LIMIT_MS = 60_000L

/**
 * The documents that providers answer piece by piece, moved in a process of their own, which can stay stuck when a
 * provider falls silent. It is not the one that reads books, so neither holds up the other.
 */
public class ServedDocuments private constructor(
    context: Context,
) {
    private val transfers = Transfers(IsolatedTransfers(context.applicationContext))

    /** Tells from the descriptor's link alone, since asking the file itself anything would already wait for its provider. */
    public fun isServed(document: ParcelFileDescriptor): Boolean = Os.readlink("/proc/self/fd/${document.fd}").startsWith(SERVED_UNDER)

    /** Takes the document over, as each of these does. */
    public fun read(document: ParcelFileDescriptor): ServedInput = transfers.read(document)

    public fun write(document: ParcelFileDescriptor): ServedOutput = transfers.write(document)

    /** Writes a document opened for reading too, which can then be read back. */
    public fun writeToReadBack(document: ParcelFileDescriptor): ServedOutput = transfers.writeToReadBack(document)

    public companion object {
        @Volatile private var shared: ServedDocuments? = null

        /** One for the whole app, so a stuck transfer is still known of once whoever asked for it has gone. */
        public fun of(context: Context): ServedDocuments =
            shared ?: synchronized(this) { shared ?: ServedDocuments(context).also { shared = it } }
    }
}

private class IsolatedTransfers(
    context: Context,
) : TransferHelper<ParcelFileDescriptor> {
    private val helpers = DocumentHelpers(CoroutineScope(SupervisorJob() + Dispatchers.IO)) { IsolatedHelper(context).start() }

    override fun serve(
        document: ParcelFileDescriptor,
        work: HelperWork,
    ): Exchange {
        val (ours, theirs) = ParcelFileDescriptor.createSocketPair()
        try {
            theirs.use { runBlocking { helpers.serve(ONLY_HELPER, document.fd, theirs.fd, work) } }
            return SocketExchange(ours)
        } catch (error: HelperEnded) {
            ours.close()
            throw IOException(error)
        } catch (error: CallTimedOut) {
            ours.close()
            throw IOException(error)
        }
    }

    override fun rest() = helpers.dismiss(ONLY_HELPER)
}

private class SocketExchange(
    private val socket: ParcelFileDescriptor,
) : Exchange {
    private val end: FileDescriptor = socket.fileDescriptor

    init {
        for (limit in intArrayOf(OsConstants.SO_RCVTIMEO, OsConstants.SO_SNDTIMEO)) {
            Os.setsockoptTimeval(end, OsConstants.SOL_SOCKET, limit, StructTimeval.fromMillis(ANSWER_LIMIT_MS))
        }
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

    override fun stopAsking() = Os.shutdown(end, OsConstants.SHUT_WR)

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
