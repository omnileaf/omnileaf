package app.omnileaf

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract

internal const val BACKUP_TYPE = "application/octet-stream"

/** A backup's document as its provider answers for it, replaceable in a folder of the device's storage the reader has given the app. */
internal class ProviderBackup(
    private val uri: Uri,
    private val context: Context,
    private val nameToTake: String? = null,
    private val document: ProviderDocument = ProviderDocument(ResolverAccess(uri, context)),
) : BackupDocument,
    PickedDocument by document {
    private val resolver = context.contentResolver
    private val documentId = reached { DocumentsContract.getDocumentId(uri) }

    /** One for the picker's link and a folder's, though a provider can name a file twice, as `home:X` and `primary:Documents/X`. */
    override val id = documentId?.let { "${uri.authority} $it" } ?: uri.toString()

    override fun size() = document.size()

    override fun makeBeside(): Beside {
        val place = storedPlace(uri.authority, documentId)
        val given = givenFolders().firstOrNull { place?.isIn(DocumentsContract.getTreeDocumentId(it)) == true }
        if (place == null || given == null) return Beside.Refused
        return beside {
            val folder = DocumentsContract.buildDocumentUriUsingTree(given, place.folderId)
            val made = DocumentsContract.createDocument(resolver, folder, BACKUP_TYPE, nameBeside(place.name))
            made?.let { ProviderBackup(it, context, place.name) }
        }
    }

    private fun givenFolders(): List<Uri> =
        resolver.persistedUriPermissions
            .filter { it.isReadPermission && it.isWritePermission }
            .map { it.uri }
            .filter { it.authority == uri.authority && DocumentsContract.isTreeUri(it) }

    override fun takeName() {
        nameToTake?.let { name -> reached { DocumentsContract.renameDocument(resolver, uri, name) } }
    }
}
