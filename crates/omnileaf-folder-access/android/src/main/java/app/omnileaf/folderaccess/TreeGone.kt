package app.omnileaf.folderaccess

import android.content.ContentResolver
import android.net.Uri
import android.os.CancellationSignal
import android.provider.DocumentsContract
import java.io.FileNotFoundException

internal class TreeGone(
    tree: String,
) : FileNotFoundException("the storage holding $tree does not answer")

/** A documents provider answers a query for a document it can't reach with no cursor at all, or with no row. */
internal fun requireTopAnswers(
    tree: String,
    rowsFound: () -> Int?,
) {
    val rows = rowsFound() ?: throw TreeGone(tree)
    if (rows == 0) {
        throw TreeGone(tree)
    }
}

/** Android's Files app opens on a dead address when a tree's storage is gone, so the tree's own document is asked for first. */
internal fun checkTreeTop(
    resolver: ContentResolver,
    tree: Uri,
    signal: CancellationSignal,
) {
    val top = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    requireTopAnswers(tree.toString()) {
        resolver.query(top, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null, signal)?.use { it.count }
    }
}
