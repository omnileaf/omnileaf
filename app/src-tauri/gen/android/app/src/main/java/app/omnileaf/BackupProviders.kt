package app.omnileaf

import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import app.omnileaf.folderaccess.transferLimit
import java.io.File
import java.io.FileNotFoundException

/** What the app asks of the documents provider that holds a saved copy, each step's failure kept to itself. */
internal class BackupProviders(
    context: Context,
) {
    private val packages = context.packageManager
    private val resolver = context.contentResolver
    private val files = DocumentFiles(context.applicationContext)

    fun placeOf(saved: Uri): SavedPlace {
        val authority = saved.authority.orEmpty()
        return savedPlace(authority, reached { DocumentsContract.getDocumentId(saved) }, reached { label(authority) })
    }

    /** Copies a document into the app's cache within a time sized for it, so a stalled provider ends in a failure, not a wait. */
    fun copy(
        document: Uri,
        limit: Long,
        staged: File,
        tell: (bytes: Long, listed: Long?) -> Unit,
    ): BackupTransfer {
        tell(0, null)
        val steps = TimedSteps()
        val listed = steps.run(transferLimit(0), { sizeOf(document) })
        val progress = CopyProgress(SystemClock::elapsedRealtime) { bytes -> tell(bytes, listed) }
        return timedCopy(
            steps,
            transferLimit(minOf(listed ?: limit, limit)),
            { transferBackup(limit, { files.read(document)?.let(progress::counting) }, { staged.outputStream() }) },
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
