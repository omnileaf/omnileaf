package app.omnileaf

import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/** What the app asks of the documents provider that holds a saved copy, each step's failure kept to itself. */
internal class BackupProviders(
    context: Context,
) {
    private val packages = context.packageManager
    private val resolver = context.contentResolver

    fun placeOf(saved: Uri): SavedPlace {
        val authority = saved.authority.orEmpty()
        return savedPlace(authority, reached { DocumentsContract.getDocumentId(saved) }, reached { label(authority) })
    }

    /** Copies a document into the app's cache within a time sized for it, so a stalled provider ends in a failure, not a wait. */
    fun copy(
        document: Uri,
        limit: Long,
        staged: File,
    ): BackupTransfer {
        val steps = TimedSteps()
        val size = steps.run(transferLimit(0), { sizeOf(document) }) ?: limit
        return timedCopy(
            steps,
            transferLimit(minOf(size, limit)),
            { transferBackup(limit, { resolver.openInputStream(document) }, { staged.outputStream() }) },
            { staged.delete() },
        )
    }

    fun sizeOf(document: Uri): Long? = reached { resolver.listedSize(document) }

    /** A provider may refuse deleting or have lost the document already; the copy is unfinished either way. */
    fun delete(document: Uri) {
        try {
            DocumentsContract.deleteDocument(resolver, document)
        } catch (_: FileNotFoundException) {
            Unit
        } catch (_: RuntimeException) {
            Unit
        }
    }

    private fun label(authority: String): String? {
        val provider =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packages.resolveContentProvider(authority, PackageManager.ComponentInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                packages.resolveContentProvider(authority, 0)
            }
        return provider?.applicationInfo?.loadLabel(packages)?.toString()
    }
}

internal fun ContentResolver.listedName(document: Uri): String? =
    query(document, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { found ->
        if (found.moveToFirst()) found.getString(0) else null
    }

internal fun ContentResolver.listedSize(document: Uri): Long? =
    query(document, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { found ->
        if (found.moveToFirst() && !found.isNull(0)) found.getLong(0) else null
    }
