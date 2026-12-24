package app.omnileaf

import android.content.Context
import android.net.Uri
import java.io.InputStream
import java.io.OutputStream

/** What a documents provider answers about one document, where any answer can be missing or fail. */
internal interface DocumentAccess {
    /** The size the provider lists the document with. */
    fun listedSize(): Long?

    /** The size of the regular file behind the document, or null for a pipe, which cannot tell an empty file from a failed one. */
    fun fileSize(): Long?

    fun openToRead(): InputStream?

    /** A regular file opened here is on its storage once it has closed without failing. */
    fun openToWrite(): OutputStream?

    /** Opens it the same way, asking the provider to empty it first. */
    fun openToReplace(): OutputStream?

    fun delete()
}

/** A picked document as its provider answers for it. */
internal class ProviderDocument(
    private val access: DocumentAccess,
) : PickedDocument {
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

    override fun size(): Long? = sizes().filter { it >= 0 }.distinct().singleOrNull()

    private fun sizes(): List<Long> = listOfNotNull(reached(access::listedSize), reached(access::fileSize))

    override fun write() = access.openToWrite()

    override fun replace() = access.openToReplace()

    override fun read() = access.openToRead()

    override fun delete() = access.delete()
}

internal class ResolverAccess(
    private val uri: Uri,
    context: Context,
) : DocumentAccess {
    private val resolver = context.contentResolver
    private val providers = BackupProviders(context)

    override fun listedSize() = providers.sizeOf(uri)

    override fun fileSize() = resolver.openFileDescriptor(uri, "r")?.use { it.statSize }?.takeIf { it >= 0 }

    override fun openToRead() = resolver.openInputStream(uri)

    override fun openToWrite() = open("w")

    override fun openToReplace() = open("wt")

    private fun open(mode: String): OutputStream? =
        resolver.openAssetFileDescriptor(uri, mode)?.let { opened ->
            val file = opened.parcelFileDescriptor
            syncedOutput(opened.createOutputStream(), file.statSize) { file.fileDescriptor.sync() }
        }

    override fun delete() = providers.delete(uri)
}
