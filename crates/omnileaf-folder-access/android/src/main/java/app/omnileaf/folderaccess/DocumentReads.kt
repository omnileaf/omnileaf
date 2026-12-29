package app.omnileaf.folderaccess

import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.IBinder
import android.os.Parcel
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import java.io.Closeable
import java.io.DataInputStream
import java.io.EOFException
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer

internal const val READ_AT_ONCE = 128 * 1024
private const val COUNT_BYTES = Int.SIZE_BYTES
private const val OPENING_BYTES = COUNT_BYTES + 2 * Long.SIZE_BYTES

/** What a helper does with a document handed to it. */
internal enum class HelperWork {
    READ,
    WRITE,

    /** Reads what it wrote through the same opening of the document, since a provider may keep it from others until that ends. */
    WRITE_AND_READ_BACK,
    ;

    val code = IBinder.FIRST_CALL_TRANSACTION + ordinal
}

internal class DocumentStat(
    val size: Long,
    val modifiedSeconds: Long,
)

internal interface ReadableDocument {
    fun stat(): DocumentStat

    /** Answers with how many bytes it read, or with the error's number below zero. */
    fun read(
        into: ByteArray,
        at: Int,
        length: Int,
        offset: Long,
    ): Int
}

/** A document opened for writing, whose every step fails unless its provider answered that it was done. */
internal interface WritableDocument {
    fun write(
        from: ByteArray,
        count: Int,
    )

    fun sync()

    fun close()
}

/**
 * Reads and writes documents in a process of its own, since a provider that never answers keeps the process that asks it
 * from ending, and the app would not start again until it had.
 */
public class DocumentReads : Service() {
    private val reads =
        object : Binder() {
            override fun onTransact(
                code: Int,
                data: Parcel,
                reply: Parcel?,
                flags: Int,
            ): Boolean {
                val work = HelperWork.entries.find { it.code == code } ?: return super.onTransact(code, data, reply, flags)
                val document = data.readFileDescriptor()
                val socket = data.readFileDescriptor()
                Thread { serve(document, socket, work) }.start()
                return true
            }
        }

    override fun onBind(intent: Intent?): IBinder = reads
}

private class OpenDocument(
    private val descriptor: ParcelFileDescriptor,
) : ReadableDocument {
    override fun stat(): DocumentStat = Os.fstat(descriptor.fileDescriptor).let { DocumentStat(it.st_size, it.st_mtime) }

    override fun read(
        into: ByteArray,
        at: Int,
        length: Int,
        offset: Long,
    ): Int =
        try {
            Os.pread(descriptor.fileDescriptor, into, at, length, offset)
        } catch (error: ErrnoException) {
            -error.errno
        }
}

private class WrittenDocument(
    private val descriptor: ParcelFileDescriptor,
) : WritableDocument {
    override fun write(
        from: ByteArray,
        count: Int,
    ) = writeWhole(count) { at, left -> Os.write(descriptor.fileDescriptor, from, at, left) }

    override fun sync() = Os.fsync(descriptor.fileDescriptor)

    /** Unlike the descriptor's own closing, this one tells when it failed. */
    override fun close() = Os.close(descriptor.fileDescriptor)
}

private fun HelperWork.answer(
    document: ParcelFileDescriptor,
    asked: InputStream,
    answers: OutputStream,
) = when (this) {
    HelperWork.READ -> {
        answerReads(OpenDocument(document), asked, answers)
    }

    HelperWork.WRITE -> {
        takeWrites(WrittenDocument(document), asked, answers)
    }

    HelperWork.WRITE_AND_READ_BACK -> {
        document.dup().use { kept ->
            takeWrites(WrittenDocument(document), asked, answers)
            answerReads(OpenDocument(kept), asked, answers)
        }
    }
}

/** A socket closed without an answer tells the app its read or write failed. */
private fun serve(
    document: ParcelFileDescriptor,
    socket: ParcelFileDescriptor,
    work: HelperWork,
) {
    holding(document, socket) {
        try {
            work.answer(document, FileInputStream(socket.fileDescriptor), FileOutputStream(socket.fileDescriptor))
        } catch (_: IOException) {
            FOLDER_ACCESS_LOG.warn(FolderAccessEvent.DOCUMENT_READS_ENDED, FolderAccessReason.NOBODY_READING)
        } catch (_: ErrnoException) {
            FOLDER_ACCESS_LOG.warn(FolderAccessEvent.DOCUMENT_READS_ENDED, FolderAccessReason.NO_DETAILS)
        }
    }
}

/** Closes the socket last, since its end tells the app that the document is no longer open here. */
internal inline fun holding(
    document: Closeable,
    socket: Closeable,
    work: () -> Unit,
) {
    socket.use { document.use { work() } }
}

/** Answers each offset and length asked for with the count of bytes read and the bytes, after the document's size and time. */
internal fun answerReads(
    document: ReadableDocument,
    questions: InputStream,
    answers: OutputStream,
) {
    val asked = DataInputStream(questions)
    val answer = ByteBuffer.allocate(COUNT_BYTES + READ_AT_ONCE)
    val stat = document.stat()
    answer.putInt(0).putLong(stat.size).putLong(stat.modifiedSeconds)
    answers.write(answer.array(), 0, OPENING_BYTES)
    while (true) {
        val offset =
            try {
                asked.readLong()
            } catch (_: EOFException) {
                return
            }
        val length = asked.readInt().coerceIn(0, READ_AT_ONCE)
        val count = document.read(answer.array(), COUNT_BYTES, length, offset)
        answer.putInt(0, count)
        answers.write(answer.array(), 0, COUNT_BYTES + count.coerceAtLeast(0))
    }
}
