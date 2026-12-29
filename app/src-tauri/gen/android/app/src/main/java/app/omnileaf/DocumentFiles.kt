package app.omnileaf

import android.content.Context
import android.content.res.AssetFileDescriptor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.system.Os
import app.omnileaf.folderaccess.ServedDocuments
import app.omnileaf.folderaccess.TransferEnding
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

/** Opens documents so that no provider that answers piece by piece can keep the app from ending by falling silent. */
internal class DocumentFiles(
    context: Context,
) {
    private val resolver = context.contentResolver
    private val served = ServedDocuments.of(context)

    /** [ending] reaches only a document its provider answers for piece by piece. */
    fun read(
        document: Uri,
        ending: TransferEnding = TransferEnding(),
    ): InputStream? {
        val opened = resolver.openAssetFileDescriptor(document, "r") ?: return null
        return if (isServed(opened)) served.read(document.provider, opened.parcelFileDescriptor, ending) else opened.createInputStream()
    }

    /** The size of the regular file behind the document, or null for a pipe, which has none. */
    fun sizeOf(document: Uri): Long? {
        val opened = resolver.openFileDescriptor(document, "r") ?: return null
        val size = if (served.isServed(opened)) served.read(document.provider, opened).use { it.size } else opened.use { it.statSize }
        return size.takeIf { it >= 0 }
    }

    fun open(
        document: Uri,
        mode: String,
    ): OpenedDocument? {
        val opened = resolver.openAssetFileDescriptor(document, mode) ?: return null
        return if (isServed(opened)) ServedDocument(served, document.provider, opened.parcelFileDescriptor) else DescribedDocument(opened)
    }

    /** Whether a document holds [bytes] once they are written, synced and read back. */
    fun holdsOnceWritten(
        document: Uri,
        bytes: ByteArray,
    ): Boolean {
        val opened = resolver.openFileDescriptor(document, "rw") ?: return false
        if (!served.isServed(opened)) return opened.use { it.holdsOnceWritten(bytes) }
        val readBack = served.writeToReadBack(document.provider, opened).run { also { write(bytes) }.readBack() }
        return readBack.use { sameStreams(bytes.inputStream(), it) }
    }

    /** A provider that hands over a part of a larger file is used in the app as before, since the helper takes whole ones. */
    private fun isServed(opened: AssetFileDescriptor) =
        opened.startOffset == 0L && opened.declaredLength < 0 && served.isServed(opened.parcelFileDescriptor)
}

private val Uri.provider: String
    get() = authority.orEmpty()

private fun ParcelFileDescriptor.holdsOnceWritten(bytes: ByteArray): Boolean {
    FileOutputStream(fileDescriptor).run {
        write(bytes)
        flush()
    }
    fileDescriptor.sync()
    val reading = FileInputStream(fileDescriptor)
    reading.channel.position(0)
    return sameStreams(bytes.inputStream(), reading)
}

/** A document its provider answers for piece by piece, which only the provider itself can empty. */
private class ServedDocument(
    private val served: ServedDocuments,
    private val provider: String,
    private val opened: ParcelFileDescriptor,
) : OpenedDocument {
    override val isRegularFile = true

    override fun empty(): Unit = throw IOException("only its provider can empty the document")

    override fun output() = served.write(provider, opened)

    override fun close() = opened.close()
}

private class DescribedDocument(
    private val opened: AssetFileDescriptor,
) : OpenedDocument {
    private val file = opened.parcelFileDescriptor
    private val size = file.statSize

    override val isRegularFile = size >= 0

    override fun empty() = Os.ftruncate(file.fileDescriptor, 0)

    override fun output() = syncedOutput(opened.createOutputStream(), size) { file.fileDescriptor.sync() }

    override fun close() = opened.close()
}
