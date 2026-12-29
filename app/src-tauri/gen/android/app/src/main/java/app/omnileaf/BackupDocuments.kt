package app.omnileaf

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.InputStream
import java.time.Duration

private const val BACKUPS_FOLDER = "Backups"
private const val SIZE_COLUMN = 3
private const val LOADING_SECONDS = 20L
private val LOADING_LIMIT: Duration = Duration.ofSeconds(LOADING_SECONDS)
private const val HOLDS_BACKUPS = Document.FLAG_SUPPORTS_WRITE or Document.FLAG_SUPPORTS_RENAME

internal sealed interface Put {
    data class Written(
        val document: Uri,
    ) : Put

    /** The provider lacks the write or rename capability, so no backup can ever be kept in this folder. */
    data object Refused : Put

    /** Anything else, an offline or vanished provider included, which a later run tries again. */
    data object Failed : Put
}

internal enum class Creation {
    MADE,

    /** The provider threw `UnsupportedOperationException`: it never makes documents here. */
    REFUSED,

    /** The provider made no document this time, which a later run tries again. */
    FAILED,
}

/** Only a refusal for good or a document lacking the write or rename capability shuts a folder out; any other failure is tried again. */
internal fun decidePut(
    creation: Creation,
    holdsBackups: () -> Boolean,
    write: () -> Put,
): Put =
    when (creation) {
        Creation.FAILED -> Put.Failed
        Creation.REFUSED -> Put.Refused
        Creation.MADE -> if (holdsBackups()) write() else Put.Refused
    }

/** Null when fewer bytes arrive than the document is listed with, since a provider that fails can end a read as if the file did. */
internal fun startOf(
    stream: InputStream,
    limit: Long,
    listedSize: Long?,
): ByteArray? {
    val buffer = ByteArray(Math.toIntExact(limit))
    val read = filled(stream, buffer, buffer.size)
    val isWhole = listedSize == null || read >= minOf(listedSize, limit)
    return if (isWhole) buffer.copyOf(read) else null
}

/** What tells a file's bytes from any others: how many there are, and their digest. */
internal data class Contents(
    val size: Long,
    val digest: String,
) {
    /** The size, a slash and the digest, so they cross to the engine as a plain string. */
    val told: String get() = "$size/$digest"
}

/** What the start of a file holds, digested without keeping it in memory; null as [startOf] is. */
internal fun contentsOf(
    stream: InputStream,
    limit: Long,
    listedSize: Long?,
    digest: (InputStream) -> String?,
): Contents? {
    val start = StartOfStream(stream, limit)
    val digested = digest(start) ?: return null
    val isWhole = listedSize == null || start.read >= minOf(listedSize, limit)
    return if (isWhole) Contents(start.read, digested) else null
}

/** The first [limit] bytes of a stream, with how many were [read]. */
private class StartOfStream(
    private val stream: InputStream,
    private val limit: Long,
) : InputStream() {
    var read = 0L
        private set

    override fun read(): Int = if (read < limit) stream.read().also { if (it >= 0) read++ } else -1

    override fun read(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        if (read >= limit) return -1
        return stream.read(buffer, offset, minOf(length.toLong(), limit - read).toInt()).also { if (it > 0) read += it }
    }
}

/** The document made under the name [wanted]; one its provider gave another name, as when a file took that name just before, is undone. */
internal fun <T : Any> madeAs(
    wanted: String,
    make: () -> T?,
    nameOf: (T) -> String?,
    undo: (T) -> Unit,
): T? {
    val made = make() ?: return null
    if ((reached { nameOf(made) } ?: wanted) == wanted) return made
    undo(made)
    return null
}

internal data class Child(
    val document: Uri,
    val isFolder: Boolean,
    val size: Long?,
)

private fun childrenIn(
    folder: Uri,
    cursor: Cursor,
): Map<String, Child> =
    buildMap {
        while (cursor.moveToNext()) {
            val name: String = cursor.getString(1) ?: continue
            val document = DocumentsContract.buildDocumentUriUsingTree(folder, cursor.getString(0))
            val size = if (cursor.isNull(SIZE_COLUMN)) null else cursor.getLong(SIZE_COLUMN)
            put(name, Child(document, cursor.getString(2) == Document.MIME_TYPE_DIR, size))
        }
    }

/** A picked folder backups go to: a home folder, in its Backups folder, or one [isChosen] for backups alone. */
internal data class BackupTree(
    val tree: Uri,
    val isChosen: Boolean,
) {
    val top: Uri
        get() = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
}

/** The documents a backup run reads and writes in the folder backups go to. */
internal class BackupDocuments(
    private val resolver: ContentResolver,
    private val files: DocumentFiles,
) {
    /** Writes the bytes as a new document and reads them back; a document that fails any step is deleted. */
    fun put(
        tree: BackupTree,
        name: String,
        bytes: ByteArray,
    ): Put {
        var refused = false
        val created =
            try {
                madeAs(
                    name,
                    { DocumentsContract.createDocument(resolver, made(tree), BACKUP_TYPE, name) },
                    resolver::listedName,
                    { reached { DocumentsContract.deleteDocument(resolver, it) } },
                )
            } catch (_: UnsupportedOperationException) {
                refused = true
                null
            }
        val creation =
            when {
                created != null -> Creation.MADE
                refused -> Creation.REFUSED
                else -> Creation.FAILED
            }
        val put = decidePut(creation, { created != null && holdsBackups(created) }) { created?.let { write(it, bytes) } ?: Put.Failed }
        if (put !is Put.Written && created != null) reached { DocumentsContract.deleteDocument(resolver, created) }
        return put
    }

    fun file(
        tree: BackupTree,
        name: String,
    ): Uri? = existing(tree)?.let { children(it)[name] }?.takeUnless { it.isFolder }?.document

    fun read(
        document: Uri,
        limit: Long,
    ): ByteArray? = files.read(document)?.use { startOf(it, limit, resolver.listedSize(document)) }

    /** The folder that holds the backups, or null when a home folder has no Backups folder yet. */
    fun existing(folder: BackupTree): Uri? = if (folder.isChosen) folder.top else existingBackupsIn(folder.top)

    private fun existingBackupsIn(top: Uri): Uri? {
        val existing = children(top)[BACKUPS_FOLDER] ?: return null
        check(existing.isFolder) { "the home folder holds a file named $BACKUPS_FOLDER" }
        return existing.document
    }

    /** Makes a home folder's Backups folder when it has none, but never a second beside a file of that name. */
    private fun made(folder: BackupTree): Uri =
        existing(folder)
            ?: requireNotNull(DocumentsContract.createDocument(resolver, folder.top, Document.MIME_TYPE_DIR, BACKUPS_FOLDER)) {
                "make the $BACKUPS_FOLDER folder"
            }

    /** Where a picker starts: with the backups, or in a home folder that has no Backups folder yet. */
    fun start(folder: BackupTree): Uri =
        if (folder.isChosen) {
            folder.top
        } else {
            children(folder.top)[BACKUPS_FOLDER]?.takeIf { it.isFolder }?.document ?: folder.top
        }

    /** A documents provider answers a listing of a folder it can't reach with no cursor at all. */
    fun children(folder: Uri): Map<String, Child> {
        val listing = DocumentsContract.buildChildDocumentsUriUsingTree(folder, DocumentsContract.getDocumentId(folder))
        val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE)
        return wholeListing(LOADING_LIMIT) {
            val cursor = requireNotNull(resolver.query(listing, columns, null, null, null)) { "list a folder of the home folder" }
            CursorListing(resolver, cursor) { childrenIn(folder, it) }
        }
    }

    /** A provider that answers no flags is trusted to write and rename, since the steps themselves still report a refusal. */
    private fun holdsBackups(document: Uri): Boolean =
        resolver.query(document, arrayOf(Document.COLUMN_FLAGS), null, null, null)?.use { flags ->
            !flags.moveToFirst() || flags.getInt(0) and HOLDS_BACKUPS == HOLDS_BACKUPS
        } ?: true

    /** Only `UnsupportedOperationException` says a provider never opens files for writing; every other failure may pass. */
    @Suppress("TooGenericExceptionCaught")
    private fun write(
        document: Uri,
        bytes: ByteArray,
    ): Put =
        try {
            if (files.holdsOnceWritten(document, bytes)) Put.Written(document) else Put.Failed
        } catch (_: UnsupportedOperationException) {
            Put.Refused
        } catch (_: Exception) {
            Put.Failed
        }
}
