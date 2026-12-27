package app.omnileaf

import android.content.Context
import android.content.res.AssetFileDescriptor
import android.net.Uri
import app.omnileaf.folderaccess.ServedDocuments
import java.io.InputStream

/** Opens documents so that no provider that answers piece by piece can keep the app from ending by falling silent. */
internal class DocumentFiles(
    context: Context,
) {
    private val resolver = context.contentResolver
    private val served = ServedDocuments.of(context)

    fun read(document: Uri): InputStream? {
        val opened = resolver.openAssetFileDescriptor(document, "r") ?: return null
        return if (isServed(opened)) served.read(opened.parcelFileDescriptor) else opened.createInputStream()
    }

    /** The size of the regular file behind the document, or null for a pipe, which has none. */
    fun sizeOf(document: Uri): Long? {
        val opened = resolver.openFileDescriptor(document, "r") ?: return null
        val size = if (served.isServed(opened)) served.read(opened).use { it.size } else opened.use { it.statSize }
        return size.takeIf { it >= 0 }
    }

    /** A provider that hands over a part of a larger file is read as before, since the helper reads whole ones. */
    private fun isServed(opened: AssetFileDescriptor) =
        opened.startOffset == 0L && opened.declaredLength < 0 && served.isServed(opened.parcelFileDescriptor)
}
