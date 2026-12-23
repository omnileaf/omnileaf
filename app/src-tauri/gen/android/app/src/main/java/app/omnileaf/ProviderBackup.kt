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

    /** The same for a document reached through the picker and through a folder, whose links differ. */
    override val id = documentId?.let { "${uri.authority} $it" } ?: uri.toString()

    override fun size() = document.size()

    override fun makeBeside(): BackupDocument? {
        val place = storedPlace(uri.authority, documentId) ?: return null
        val made = givenFolders().firstNotNullOfOrNull { given -> reached { makeIn(given, place) } } ?: return null
        return ProviderBackup(made, context, place.name)
    }

    private fun givenFolders(): List<Uri> =
        resolver.persistedUriPermissions
            .filter { it.isReadPermission && it.isWritePermission }
            .map { it.uri }
            .filter { it.authority == uri.authority && DocumentsContract.isTreeUri(it) }

    /** The provider refuses a folder outside [given], so only the folder the reader gave, or one inside it, takes the document. */
    private fun makeIn(
        given: Uri,
        place: StoredPlace,
    ): Uri? {
        val folder = DocumentsContract.buildDocumentUriUsingTree(given, place.folderId)
        return DocumentsContract.createDocument(resolver, folder, BACKUP_TYPE, nameBeside(place.name))
    }

    override fun takeName() {
        nameToTake?.let { name -> reached { DocumentsContract.renameDocument(resolver, uri, name) } }
    }
}
