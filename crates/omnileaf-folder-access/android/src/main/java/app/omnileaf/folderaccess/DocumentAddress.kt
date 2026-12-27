package app.omnileaf.folderaccess

import android.net.Uri
import android.provider.DocumentsContract

internal data class DocumentAddress(
    val authority: String,
    val documentId: String,
)

internal fun treeAddressOf(tree: Uri): DocumentAddress? {
    val authority = tree.authority ?: return null
    val id = runCatching { DocumentsContract.getTreeDocumentId(tree) }.getOrNull() ?: return null
    return DocumentAddress(authority, id)
}
