package app.omnileaf

import android.content.Context
import android.net.Uri

/** A picked document as its provider answers for it. */
internal class ProviderDocument(
    private val uri: Uri,
    context: Context,
) : PanelDocument {
    private val resolver = context.contentResolver
    private val providers = BackupProviders(context)

    /** A provider may leave a file's size out, so its first byte is asked for as well. */
    override fun isEmpty(): Boolean {
        val size = providers.sizeOf(uri) ?: 0
        return size == 0L && reached { resolver.openInputStream(uri)?.use { it.read() < 0 } } != false
    }

    override fun write() = resolver.openOutputStream(uri, "wt")

    override fun read() = resolver.openInputStream(uri)

    override fun delete() = providers.delete(uri)
}
