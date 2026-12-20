package app.omnileaf

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import androidx.core.net.toUri

private const val BACKUPS_FOLDER = "Backups"
private const val BACKUP_TYPE = "application/octet-stream"
private const val NO_DESCRIPTOR = -1

/** The Backups folder inside a home folder picked on Android, which the backup engine calls by these names through JNI. */
internal interface BackupHomes {
    /** The names in the Backups folder, made when missing, or null when Android no longer lets the app reach the home folder. */
    fun names(tree: String): Array<String>?

    /** A descriptor open for reading and writing on a new file, which the engine takes over, or -1 when the file can't be made. */
    fun create(
        tree: String,
        name: String,
    ): Int

    fun rename(
        tree: String,
        from: String,
        to: String,
    ): Boolean

    fun delete(
        tree: String,
        name: String,
    ): Boolean
}

private data class Child(
    val document: Uri,
    val isFolder: Boolean,
)

internal class TreeBackupHomes(
    private val resolver: ContentResolver,
) : BackupHomes {
    override fun names(tree: String): Array<String>? = reached { children(backups(tree.toUri())).keys.toTypedArray() }

    override fun create(
        tree: String,
        name: String,
    ): Int =
        reached {
            val created = DocumentsContract.createDocument(resolver, backups(tree.toUri()), BACKUP_TYPE, name)
            created?.let { resolver.openFileDescriptor(it, "rw") }?.detachFd()
        } ?: NO_DESCRIPTOR

    override fun rename(
        tree: String,
        from: String,
        to: String,
    ): Boolean = reached { file(tree.toUri(), from)?.let { DocumentsContract.renameDocument(resolver, it, to) != null } } == true

    override fun delete(
        tree: String,
        name: String,
    ): Boolean = reached { file(tree.toUri(), name)?.let { DocumentsContract.deleteDocument(resolver, it) } } == true

    private fun file(
        tree: Uri,
        name: String,
    ): Uri? = children(backups(tree))[name]?.takeUnless { it.isFolder }?.document

    /** A file named Backups in the way counts as a folder the app can't reach, rather than making a second folder beside it. */
    private fun backups(tree: Uri): Uri {
        val top = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        val existing = children(top)[BACKUPS_FOLDER]
        if (existing != null) {
            check(existing.isFolder) { "the home folder holds a file named $BACKUPS_FOLDER" }
            return existing.document
        }
        return requireNotNull(DocumentsContract.createDocument(resolver, top, Document.MIME_TYPE_DIR, BACKUPS_FOLDER)) {
            "make the $BACKUPS_FOLDER folder"
        }
    }

    /** A documents provider answers a listing of a folder it can't reach with no cursor at all. */
    private fun children(folder: Uri): Map<String, Child> {
        val listing = DocumentsContract.buildChildDocumentsUriUsingTree(folder, DocumentsContract.getDocumentId(folder))
        val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE)
        val cursor = requireNotNull(resolver.query(listing, columns, null, null, null)) { "list a folder of the home folder" }
        return cursor.use {
            buildMap {
                while (it.moveToNext()) {
                    val name: String = it.getString(1) ?: continue
                    val document = DocumentsContract.buildDocumentUriUsingTree(folder, it.getString(0))
                    put(name, Child(document, it.getString(2) == Document.MIME_TYPE_DIR))
                }
            }
        }
    }
}

/** A revoked grant, a moved folder and a vanished provider each throw differently; the engine needs only the failure. */
@Suppress("TooGenericExceptionCaught")
private inline fun <T> reached(step: () -> T?): T? =
    try {
        step()
    } catch (_: Exception) {
        null
    }
