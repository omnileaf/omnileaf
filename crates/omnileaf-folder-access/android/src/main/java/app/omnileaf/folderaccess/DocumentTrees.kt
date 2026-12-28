package app.omnileaf.folderaccess

import android.content.Context
import android.database.ContentObserver
import android.database.Cursor
import android.net.Uri
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import kotlinx.coroutines.CompletableDeferred
import java.io.FileNotFoundException

internal class ListingIncomplete(
    listing: String,
) : Exception("the documents provider is still loading $listing")

internal class ListingFailed(
    message: String,
) : Exception(message)

internal class DocumentTrees(
    context: Context,
    private val grants: TreeGrants,
) {
    private val resolver = context.contentResolver
    private val storageNames = StorageNames(context)

    suspend fun children(
        tree: Uri,
        folder: String?,
        signal: CancellationSignal,
    ): JSObject {
        val folderId = folder ?: DocumentsContract.getTreeDocumentId(tree)
        val listing = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folderId)
        while (true) {
            query(listing, LISTED_COLUMNS, signal).use { cursor ->
                cursor.failIfTheProviderDid()
                if (!cursor.isLoading()) {
                    return JSObject().put("documents", listedDocuments(cursor))
                }
                awaitMore(cursor, listing)
            }
        }
    }

    fun describeDocument(
        tree: Uri,
        document: String,
        signal: CancellationSignal,
    ): JSObject =
        query(DocumentsContract.buildDocumentUriUsingTree(tree, document), LISTED_COLUMNS, signal).use { cursor ->
            JSObject().put("documents", listedDocuments(cursor))
        }

    fun open(
        tree: Uri,
        document: String,
        signal: CancellationSignal,
    ): ParcelFileDescriptor {
        val uri = DocumentsContract.buildDocumentUriUsingTree(tree, document)
        return resolver.openFileDescriptor(uri, "r", signal) ?: throw FileNotFoundException("open $uri")
    }

    fun delete(
        tree: Uri,
        document: String,
    ) {
        val isWritable = grants.canWrite(tree)
        deleteIfGranted(tree.toString(), document, isWritable) {
            DocumentsContract.deleteDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, document))
        }
    }

    /** A provider that can't trace a document up its tree throws or answers nothing, which reads as a place it can't vouch for. */
    fun place(
        tree: Uri,
        document: String,
        signal: CancellationSignal,
    ): JSObject {
        val traced =
            try {
                DocumentsContract.findDocumentPath(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, document))
            } catch (_: UnsupportedOperationException) {
                null
            }
        val below = idsBelowTop(traced?.path, DocumentsContract.getTreeDocumentId(tree)) ?: return JSObject()
        val names = JSArray()
        below.forEach { id -> names.put(nameOf(DocumentsContract.buildDocumentUriUsingTree(tree, id), signal)) }
        return JSObject().put("names", names)
    }

    fun describe(
        tree: Uri,
        signal: CancellationSignal,
    ): JSObject {
        val documentId = DocumentsContract.getTreeDocumentId(tree)
        val document = DocumentsContract.buildDocumentUriUsingTree(tree, documentId)
        return JSObject()
            .put("uri", tree.toString())
            .put("documentId", documentId)
            .put("name", nameOf(document, signal))
            .put("storageName", storageNames.of(tree, documentId))
    }

    private fun nameOf(
        document: Uri,
        signal: CancellationSignal,
    ): String =
        query(document, arrayOf(Document.COLUMN_DISPLAY_NAME), signal).use { cursor ->
            if (!cursor.moveToFirst()) {
                throw FileNotFoundException("name $document")
            }
            cursor.getString(0) ?: throw FileNotFoundException("name $document")
        }

    /** A documents provider answers a query for a document it can't find with no cursor at all. */
    private fun query(
        uri: Uri,
        columns: Array<String>,
        signal: CancellationSignal,
    ): Cursor = resolver.query(uri, columns, null, null, null, signal) ?: throw FileNotFoundException("query $uri")

    /** A documents provider still loading a listing notifies the cursor's notification URI once it holds more. */
    private suspend fun awaitMore(
        cursor: Cursor,
        listing: Uri,
    ) {
        val notifying = cursor.notificationUri ?: throw ListingIncomplete(listing.toString())
        val changed = CompletableDeferred<Unit>()
        val observer =
            object : ContentObserver(null) {
                override fun onChange(selfChange: Boolean) {
                    changed.complete(Unit)
                }
            }
        resolver.registerContentObserver(notifying, true, observer)
        try {
            changed.await()
        } finally {
            resolver.unregisterContentObserver(observer)
        }
    }
}

/** A documents provider flags a listing it is still fetching in the cursor's extras. */
private fun Cursor.isLoading(): Boolean = extras.getBoolean(DocumentsContract.EXTRA_LOADING, false)

/** A documents provider reports a listing it failed to fetch in the cursor's extras, with whatever rows it had. */
private fun Cursor.failIfTheProviderDid() {
    extras.getString(DocumentsContract.EXTRA_ERROR)?.let { throw ListingFailed(it) }
}
