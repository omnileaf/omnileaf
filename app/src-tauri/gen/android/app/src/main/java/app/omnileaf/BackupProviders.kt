package app.omnileaf

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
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
