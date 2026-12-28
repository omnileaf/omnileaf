package app.omnileaf.folderaccess

import android.content.ContentResolver
import android.net.Uri
import android.os.CancellationSignal
import android.provider.DocumentsContract
import java.io.FileNotFoundException

/** The message names no folder, because it can reach a log a person shares. */
internal class TreeGone : FileNotFoundException("the storage holding the folder does not answer")

/** A documents provider answers a query for a document it can't reach with no cursor at all, or with no row. */
internal fun requireTopAnswers(rowsFound: () -> Int?) {
    val rows = rowsFound() ?: throw TreeGone()
    if (rows == 0) {
        throw TreeGone()
    }
}

/** Only a provider that found no such folder says it isn't there, not one that is slow or keeps the app out. */
internal suspend fun isThere(checkTop: suspend () -> Unit): Boolean =
    try {
        checkTop()
        true
    } catch (_: TreeGone) {
        false
    } catch (_: CallTimedOut) {
        true
    } catch (_: SecurityException) {
        true
    }

/** Android's Files app opens on a dead address when a tree's storage is gone, so the tree's own document is asked for first. */
internal fun checkTreeTop(
    resolver: ContentResolver,
    tree: Uri,
    signal: CancellationSignal,
) {
    val top = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    requireTopAnswers {
        resolver.query(top, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null, signal)?.use { it.count }
    }
}
