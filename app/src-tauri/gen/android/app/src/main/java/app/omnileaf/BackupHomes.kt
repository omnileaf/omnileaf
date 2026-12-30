package app.omnileaf

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import androidx.core.net.toUri
import app.omnileaf.folderaccess.isTreeDeleted
import app.omnileaf.folderaccess.transferLimit
import java.time.Duration
import java.util.concurrent.atomic.AtomicBoolean

private const val PUT = 0
private const val NOT_PUT = -1
private const val CANNOT_HOLD_BACKUPS = -2

/** What [BackupHomes.rename] answers in place of a name when the provider never renames. */
internal const val RENAME_REFUSED = ""

/** What listing, renaming or deleting may take, which moves nothing. */
private val STEP_LIMIT: Duration = transferLimit(0)

/** Reaches each [BackupTree] for the backup engine, which calls these by name through JNI. */
internal interface BackupHomes {
    /** Each backup file as [listed], none without a Backups folder, or null when the tree can no longer be reached. */
    fun files(
        tree: String,
        isChosen: Boolean,
    ): Array<String>?

    /** True only once the tree is known to be deleted, never while it merely fails to answer. */
    fun noLongerExists(
        tree: String,
        isChosen: Boolean,
    ): Boolean

    /** 0 once [bytes] are written, flushed and read back unchanged, -2 when the provider can't hold backups, else -1. */
    fun put(
        tree: String,
        isChosen: Boolean,
        name: String,
        bytes: ByteArray,
    ): Int

    /** The first [limit] bytes of a file, or all of them when it holds fewer, and null when they can't be read whole. */
    fun read(
        tree: String,
        isChosen: Boolean,
        name: String,
        limit: Long,
    ): ByteArray?

    /** The name the file has afterwards, empty when the folder's provider refuses renaming, or null when it told nothing. */
    fun rename(
        tree: String,
        isChosen: Boolean,
        from: String,
        to: String,
    ): String?

    fun delete(
        tree: String,
        isChosen: Boolean,
        name: String,
    ): Boolean

    /** What the first [limit] bytes of a file are, or all of a shorter one, as [Contents.told], and null when they can't be read whole. */
    fun contents(
        tree: String,
        isChosen: Boolean,
        name: String,
        limit: Long,
    ): String?

    /** True once the file holding exactly [size] bytes of this [digest] is deleted; another saved over it since it was read stays. */
    fun deleteIfHolds(
        tree: String,
        isChosen: Boolean,
        name: String,
        size: Long,
        digest: String,
    ): Boolean
}

/**
 * Each step has its own time limit, the write's sized for the backup, so a hung provider costs no more than that step.
 * One that hung while it moved a document may stay refused in later runs until it answers or the app starts again.
 */
internal class TreeBackupHomes(
    private val context: Context,
    private val steps: TimedSteps = TimedSteps(),
) : BackupHomes {
    private val resolver = context.contentResolver
    private val files = DocumentFiles(context)
    private val documents = BackupDocuments(resolver, files)

    private fun folder(
        tree: String,
        isChosen: Boolean,
    ) = BackupTree(tree.toUri(), isChosen)

    override fun files(
        tree: String,
        isChosen: Boolean,
    ): Array<String>? =
        steps.run(
            STEP_LIMIT,
            {
                reached {
                    val folder = documents.existing(folder(tree, isChosen))
                    if (folder ==
                        null
                    ) {
                        emptyArray()
                    } else {
                        documents.children(folder).map { (name, child) -> listed(child.size, name, child.isFolder) }.toTypedArray()
                    }
                }
            },
        )

    override fun noLongerExists(
        tree: String,
        isChosen: Boolean,
    ): Boolean = steps.run(STEP_LIMIT, { reached { isTreeDeleted(context, tree.toUri()) } }) == true

    override fun put(
        tree: String,
        isChosen: Boolean,
        name: String,
        bytes: ByteArray,
    ): Int =
        when (
            steps.run(transferLimit(bytes.size.toLong()), {
                reached { documents.put(folder(tree, isChosen), name, bytes) }
            }, resolver::undo)
        ) {
            is Put.Written -> PUT
            Put.Refused -> CANNOT_HOLD_BACKUPS
            Put.Failed, null -> NOT_PUT
        }

    override fun read(
        tree: String,
        isChosen: Boolean,
        name: String,
        limit: Long,
    ): ByteArray? =
        steps.run(transferLimit(limit), {
            reached { documents.file(folder(tree, isChosen), name)?.let { documents.read(it, limit) } }
        })

    override fun rename(
        tree: String,
        isChosen: Boolean,
        from: String,
        to: String,
    ): String? = steps.run(STEP_LIMIT, { reached { renamed(folder(tree, isChosen), from, to) } })

    override fun delete(
        tree: String,
        isChosen: Boolean,
        name: String,
    ): Boolean =
        steps.deleteWhileAwaited(STEP_LIMIT, {
            documents.file(folder(tree, isChosen), name)
        }) { DocumentsContract.deleteDocument(resolver, it) }

    override fun contents(
        tree: String,
        isChosen: Boolean,
        name: String,
        limit: Long,
    ): String? =
        steps
            .run(transferLimit(limit), {
                reached { documents.file(folder(tree, isChosen), name)?.let { files.contentsOf(it, limit, resolver.listedSize(it)) } }
            })
            ?.told

    override fun deleteIfHolds(
        tree: String,
        isChosen: Boolean,
        name: String,
        size: Long,
        digest: String,
    ): Boolean =
        steps.deleteWhileAwaited(transferLimit(size), {
            findHolding(Contents(size, digest), { documents.file(folder(tree, isChosen), name) }) { document, limit ->
                files.contentsOf(document, limit, resolver.listedSize(document))
            }
        }) { DocumentsContract.deleteDocument(resolver, it) }

    private fun renamed(
        tree: BackupTree,
        from: String,
        to: String,
    ): String? =
        documents.file(tree, from)?.let { document ->
            renameTo(document, from, to, { found, name -> DocumentsContract.renameDocument(resolver, found, name) }, resolver::listedName)
        }
}

/** A write that finished after its run gave up is deleted, so the engine never names a file it stopped waiting for. */
private fun ContentResolver.undo(put: Put) {
    if (put is Put.Written) reached { DocumentsContract.deleteDocument(this, put.document) }
}

private fun DocumentFiles.contentsOf(
    document: Uri,
    limit: Long,
    listedSize: Long?,
): Contents? = read(document)?.use { contentsOf(it, limit, listedSize, NativeBackup::digest) }

/** The document [find] answers, only while it holds exactly [contents], so what is then deleted is the very document compared. */
internal fun <T : Any> findHolding(
    contents: Contents,
    find: () -> T?,
    contentsOf: (T, Long) -> Contents?,
): T? = find()?.takeIf { found -> contentsOf(found, contents.size + 1) == contents }

/** A name looked up too late may by then be another file's, so what [find] answers is deleted only while the run still waits. */
internal fun <T : Any> TimedSteps.deleteWhileAwaited(
    limit: Duration,
    find: () -> T?,
    delete: (T) -> Boolean,
): Boolean {
    val isAwaited = AtomicBoolean(true)
    val isDeleted = run(limit, { reached { find()?.takeIf { isAwaited.get() }?.let(delete) } })
    isAwaited.set(false)
    return isDeleted == true
}

/** The name the document has in the end: one given a third name, as when a file took the wanted one just before, gets its old one back. */
internal fun <T : Any> renameTo(
    document: T,
    from: String,
    wanted: String,
    rename: (T, String) -> T?,
    nameOf: (T) -> String?,
): String? {
    val renamed =
        try {
            rename(document, wanted)
        } catch (_: UnsupportedOperationException) {
            return RENAME_REFUSED
        }
    return renamed?.let { found ->
        val given = reached { nameOf(found) } ?: wanted
        if (given == wanted) wanted else nameOnceUndone(found, from, given, rename, nameOf)
    }
}

/** The name of a document given the name [given] once its old one is asked for again. */
private fun <T : Any> nameOnceUndone(
    renamed: T,
    from: String,
    given: String,
    rename: (T, String) -> T?,
    nameOf: (T) -> String?,
): String {
    val restored = reached { rename(renamed, from) }
    return reached { nameOf(restored ?: renamed) } ?: if (restored == null) given else from
}

/** A file's size, empty when the provider tells none, or `folder`, a slash and the name, so a listing crosses as plain strings. */
internal fun listed(
    size: Long?,
    name: String,
    isFolder: Boolean = false,
): String = "${if (isFolder) "folder" else size?.takeIf { it >= 0 } ?: ""}/$name"

/** A revoked grant, a moved folder and a vanished provider each throw differently; the engine needs only the failure. */
@Suppress("TooGenericExceptionCaught")
internal inline fun <T> reached(step: () -> T?): T? =
    try {
        step()
    } catch (_: Exception) {
        null
    }
