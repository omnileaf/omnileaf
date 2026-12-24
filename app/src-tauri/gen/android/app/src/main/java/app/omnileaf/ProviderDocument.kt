package app.omnileaf

import android.content.Context
import android.content.res.AssetFileDescriptor
import android.net.Uri
import android.provider.DocumentsContract
import android.system.Os
import java.io.Closeable
import java.io.InputStream
import java.io.OutputStream

/** A document open for writing that still holds what it held, unless its provider emptied it to open it. */
internal interface OpenedDocument : Closeable {
    /** Whether it can be emptied where it is, which a pipe to its provider cannot. */
    val isRegularFile: Boolean

    fun empty()

    /** Takes the document over; a regular file is on its storage once this has closed without failing. */
    fun output(): OutputStream
}

/** What a documents provider answers about one document, where any answer can be missing or fail. */
internal interface DocumentAccess {
    val id: String

    /** The size the provider lists the document with. */
    fun listedSize(): Long?

    /** The size of the regular file behind the document, or null for a pipe, which cannot tell an empty file from a failed one. */
    fun fileSize(): Long?

    fun openToRead(): InputStream?

    fun openToWrite(): OpenedDocument?

    /** Asks the provider to empty the document as it opens it. */
    fun openToReplace(): OpenedDocument?

    fun delete()
}

/** A picked document as its provider answers for it. */
internal class ProviderDocument(
    private val access: DocumentAccess,
) : PickedDocument {
    override val id = access.id

    /** Only a size of nothing shows a document to be empty, since a read can also end at once because the provider failed. */
    override fun content(): DocumentContent {
        val sizes = sizes()
        val isAtEnd = reached { access.openToRead()?.use { it.read() < 0 } }
        return when {
            isAtEnd == false || sizes.any { it > 0 } -> DocumentContent.SOMETHING
            isAtEnd == true && sizes.any { it == 0L } -> DocumentContent.NOTHING
            else -> DocumentContent.UNKNOWN
        }
    }

    override fun isEmptyFile() = reached(access::fileSize) == 0L

    override fun size(): Long? = sizes().filter { it >= 0 }.distinct().singleOrNull()

    private fun sizes(): List<Long> = listOfNotNull(reached(access::listedSize), reached(access::fileSize))

    override fun write() = access.openToWrite()?.output()

    override fun replace(mayEmpty: () -> Boolean): OutputStream? {
        val isPipe = reached(access::fileSize) == null
        val opened = if (isPipe) null else access.openToWrite()
        val isAllowed = (isPipe || opened != null) && mayEmpty()
        if (isAllowed && opened?.isEmptied() == true) return opened.output()
        opened?.close()
        return if (isAllowed) access.openToReplace()?.output() else null
    }

    override fun read() = access.openToRead()

    override fun delete() = access.delete()
}

private fun OpenedDocument.isEmptied(): Boolean = isRegularFile && reached { empty() } != null

internal class ResolverAccess(
    private val uri: Uri,
    context: Context,
) : DocumentAccess {
    private val resolver = context.contentResolver
    private val providers = BackupProviders(context)
    private val documentId = reached { DocumentsContract.getDocumentId(uri) }

    override val id = documentId?.let { "${uri.authority} $it" } ?: uri.toString()

    override fun listedSize() = providers.sizeOf(uri)

    override fun fileSize() = resolver.openFileDescriptor(uri, "r")?.use { it.statSize }?.takeIf { it >= 0 }

    override fun openToRead() = resolver.openInputStream(uri)

    override fun openToWrite() = open("w")

    override fun openToReplace() = open("wt")

    private fun open(mode: String): OpenedDocument? = resolver.openAssetFileDescriptor(uri, mode)?.let(::DescribedDocument)

    override fun delete() = providers.delete(uri)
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
