package app.omnileaf

import android.content.ContentResolver
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import androidx.core.net.toUri
import java.time.Duration

private const val BACKUPS_FOLDER = "Backups"
private const val BACKUP_TYPE = "application/octet-stream"
private const val NO_DESCRIPTOR = -1
private const val CANNOT_HOLD_BACKUPS = -2
private const val RENAMED = 0
private const val NOT_RENAMED = 1
private const val RENAME_REFUSED = 2
private const val HOLDS_BACKUPS = Document.FLAG_SUPPORTS_WRITE or Document.FLAG_SUPPORTS_RENAME

/** Local folder steps take well under a second and a job may run ten minutes, so a minute bounds a slow provider. */
private val FOLDER_STEPS_LIMIT: Duration = Duration.ofMinutes(1)

/** The Backups folder inside a home folder picked on Android, which the backup engine calls by these names through JNI. */
internal interface BackupHomes {
    /** The names in the Backups folder, made when missing, or null when Android no longer lets the app reach the home folder. */
    fun names(tree: String): Array<String>?

    /** A read-write descriptor the engine takes over, -2 when the provider can't write or rename it, or -1 on failure. */
    fun create(
        tree: String,
        name: String,
    ): Int

    /** 0 once renamed, 2 when the folder's provider refuses renaming, or 1 when the rename failed otherwise. */
    fun rename(
        tree: String,
        from: String,
        to: String,
    ): Int

    fun delete(
        tree: String,
        name: String,
    ): Boolean
}

private data class Child(
    val document: Uri,
    val isFolder: Boolean,
)

private sealed interface Created {
    data class Opened(
        val document: Uri,
        val file: ParcelFileDescriptor,
    ) : Created

    data object Refused : Created
}

internal class TreeBackupHomes(
    private val resolver: ContentResolver,
    private val steps: TimedSteps = TimedSteps(FOLDER_STEPS_LIMIT),
) : BackupHomes {
    override fun names(tree: String): Array<String>? = steps.run({ reached { children(backups(tree.toUri())).keys.toTypedArray() } })

    override fun create(
        tree: String,
        name: String,
    ): Int =
        when (val created = steps.run({ reached { createOpen(tree.toUri(), name) } }, ::undo)) {
            is Created.Opened -> created.file.detachFd()
            Created.Refused -> CANNOT_HOLD_BACKUPS
            null -> NO_DESCRIPTOR
        }

    override fun rename(
        tree: String,
        from: String,
        to: String,
    ): Int = steps.run({ reached { renamed(tree.toUri(), from, to) } }) ?: NOT_RENAMED

    override fun delete(
        tree: String,
        name: String,
    ): Boolean = steps.run({ reached { file(tree.toUri(), name)?.let { DocumentsContract.deleteDocument(resolver, it) } } }) == true

    /** A provider unable to write or rename would leave a cut or misnamed file each run, so the document is deleted. */
    private fun createOpen(
        tree: Uri,
        name: String,
    ): Created? {
        val created = DocumentsContract.createDocument(resolver, backups(tree), BACKUP_TYPE, name) ?: return null
        val opened = if (resolver.holdsBackups(created)) resolver.openForWriting(created) else null
        if (opened == null) {
            DocumentsContract.deleteDocument(resolver, created)
            return Created.Refused
        }
        return Created.Opened(created, opened)
    }

    private fun renamed(
        tree: Uri,
        from: String,
        to: String,
    ): Int {
        val document = file(tree, from) ?: return NOT_RENAMED
        return try {
            if (DocumentsContract.renameDocument(resolver, document, to) != null) RENAMED else NOT_RENAMED
        } catch (_: UnsupportedOperationException) {
            RENAME_REFUSED
        }
    }

    /** A file made after its run gave up waiting is closed and deleted, so it never lingers half written. */
    private fun undo(created: Created) {
        if (created is Created.Opened) {
            created.file.close()
            reached { DocumentsContract.deleteDocument(resolver, created.document) }
        }
    }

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

private fun ContentResolver.openForWriting(document: Uri): ParcelFileDescriptor? = reached { openFileDescriptor(document, "rw") }

/** A provider that answers no flags is trusted to write and rename, since the steps themselves still report a refusal. */
private fun ContentResolver.holdsBackups(document: Uri): Boolean =
    query(document, arrayOf(Document.COLUMN_FLAGS), null, null, null)?.use { flags ->
        !flags.moveToFirst() || flags.getInt(0) and HOLDS_BACKUPS == HOLDS_BACKUPS
    } ?: true

/** A revoked grant, a moved folder and a vanished provider each throw differently; the engine needs only the failure. */
@Suppress("TooGenericExceptionCaught")
private inline fun <T> reached(step: () -> T?): T? =
    try {
        step()
    } catch (_: Exception) {
        null
    }
