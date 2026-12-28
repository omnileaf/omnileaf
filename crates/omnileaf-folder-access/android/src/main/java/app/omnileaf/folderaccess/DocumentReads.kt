package app.omnileaf.folderaccess

import android.app.Service
import android.content.Intent
import android.os.Binder
import android.os.IBinder
import android.os.Parcel
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import java.io.DataInputStream
import java.io.EOFException
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer

internal const val SERVE_DOCUMENT = IBinder.FIRST_CALL_TRANSACTION
internal const val READ_AT_ONCE = 128 * 1024
private const val COUNT_BYTES = Int.SIZE_BYTES
private const val OPENING_BYTES = COUNT_BYTES + 2 * Long.SIZE_BYTES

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

/**
 * Reads documents in a process of its own, since a read whose provider never answers keeps the process it is in from
 * ending, and the app would not start again until it had.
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
                if (code != SERVE_DOCUMENT) return super.onTransact(code, data, reply, flags)
                val document = data.readFileDescriptor()
                val socket = data.readFileDescriptor()
                Thread { serve(document, socket) }.start()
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

/** A socket closed without an answer tells the app its read failed. */
private fun serve(
    document: ParcelFileDescriptor,
    socket: ParcelFileDescriptor,
) {
    document.use {
        socket.use {
            try {
                answerReads(
                    OpenDocument(document),
                    FileInputStream(socket.fileDescriptor),
                    FileOutputStream(socket.fileDescriptor),
                )
            } catch (_: IOException) {
                FOLDER_ACCESS_LOG.warn(FolderAccessEvent.DOCUMENT_READS_ENDED, FolderAccessReason.NOBODY_READING)
            } catch (_: ErrnoException) {
                FOLDER_ACCESS_LOG.warn(FolderAccessEvent.DOCUMENT_READS_ENDED, FolderAccessReason.NO_DETAILS)
            }
        }
    }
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
