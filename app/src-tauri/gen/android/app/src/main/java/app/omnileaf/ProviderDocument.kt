package app.omnileaf

import android.content.Context
import android.net.Uri
import java.io.InputStream
import java.io.OutputStream

/** What a documents provider answers about one document, where any answer can be missing or fail. */
internal interface DocumentAccess {
    fun size(): Long?

    fun openToRead(): InputStream?

    fun openToWrite(): OutputStream?

    fun delete()
}

/** A picked document as its provider answers for it. */
internal class ProviderDocument(
    private val access: DocumentAccess,
) : PanelDocument {
    /** A provider may leave a file's size out or give an old one, so only a read that ends at once shows a document to be empty. */
    override fun content(): PanelContent {
        val size = reached { access.size() }
        val isAtEnd = reached { access.openToRead()?.use { it.read() < 0 } }
        return when {
            size != null && size > 0 -> PanelContent.SOMETHING
            isAtEnd == null -> PanelContent.UNKNOWN
            isAtEnd -> PanelContent.NOTHING
            else -> PanelContent.SOMETHING
        }
    }

    override fun write() = access.openToWrite()

    override fun read() = access.openToRead()

    override fun delete() = access.delete()
}

internal class ResolverAccess(
    private val uri: Uri,
    context: Context,
) : DocumentAccess {
    private val resolver = context.contentResolver
    private val providers = BackupProviders(context)

    override fun size() = providers.sizeOf(uri)

    override fun openToRead() = resolver.openInputStream(uri)

    override fun openToWrite() = resolver.openOutputStream(uri, "wt")

    override fun delete() = providers.delete(uri)
}
