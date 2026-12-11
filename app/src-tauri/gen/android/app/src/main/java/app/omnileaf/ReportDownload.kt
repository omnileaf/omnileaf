package app.omnileaf

import android.app.DownloadManager
import android.content.ContentResolver
import android.content.ContentValues
import android.os.Environment
import android.provider.MediaStore
import java.io.IOException

internal fun interface DownloadWriter {
    fun write(
        name: String,
        mime: String,
        text: String,
    ): String
}

internal fun saveToDownloads(
    writer: DownloadWriter,
    name: String,
    text: String,
): String = writer.write(name, "text/plain", text)

internal fun interface ViewStarter {
    /** Answers false when no app on the phone takes the view. */
    fun start(action: String): Boolean
}

/** Android's Downloads view lists the collection the report was saved into, with no permission asked. */
internal fun showDownloads(starter: ViewStarter) {
    if (!starter.start(DownloadManager.ACTION_VIEW_DOWNLOADS)) throw IOException("no app on the phone shows Downloads")
}

/** MediaStore renames a file that would collide, so the name it kept is what the person finds in Downloads. */
internal class MediaStoreDownloads(
    private val resolver: ContentResolver,
) : DownloadWriter {
    override fun write(
        name: String,
        mime: String,
        text: String,
    ): String {
        val details =
            ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
        val uri =
            resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, details)
                ?: throw IOException("the Downloads collection refused the new file")
        try {
            val stream = resolver.openOutputStream(uri) ?: throw IOException("open the new file in Downloads")
            stream.use { it.write(text.toByteArray()) }
            resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            return keptName(uri) ?: name
        } catch (failure: IOException) {
            resolver.delete(uri, null, null)
            throw failure
        }
    }

    private fun keptName(uri: android.net.Uri): String? =
        resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
}
