package app.omnileaf

import android.app.DownloadManager
import android.content.ContentResolver
import android.content.ContentValues
import android.os.Environment
import android.provider.MediaStore
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

internal fun interface DownloadWriter {
    fun write(
        name: String,
        mime: String,
        bytes: ByteArray,
    ): String
}

internal fun saveToDownloads(
    writer: DownloadWriter,
    name: String,
    text: String,
    screenshot: ByteArray? = null,
): String {
    val report = text.toByteArray()
    if (screenshot == null) return writer.write(name, "text/plain", report)

    val archive = ByteArrayOutputStream()
    ZipOutputStream(archive).use { zip ->
        zip.writeEntry(name, report)
        zip.writeEntry("screenshot.png", screenshot)
    }
    val zipName = "${name.removeSuffix(".txt")}.zip"
    return writer.write(zipName, "application/zip", archive.toByteArray())
}

private fun ZipOutputStream.writeEntry(
    name: String,
    bytes: ByteArray,
) {
    putNextEntry(ZipEntry(name))
    write(bytes)
    closeEntry()
}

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
        bytes: ByteArray,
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
        return finishDownload(
            write = {
                val stream = resolver.openOutputStream(uri) ?: throw IOException("open the new file in Downloads")
                stream.use { it.write(bytes) }
            },
            nameInDownloads = { keptName(uri) },
            publish = {
                val published = resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                if (published != 1) throw IOException("publish the new file in Downloads")
            },
            rollback = {
                if (resolver.delete(uri, null, null) != 1) throw IOException("remove the failed file from Downloads")
            },
        )
    }

    private fun keptName(uri: android.net.Uri): String? =
        resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
}

internal fun finishDownload(
    write: () -> Unit,
    nameInDownloads: () -> String?,
    publish: () -> Unit,
    rollback: () -> Unit,
): String =
    runCatching {
        write()
        if (nameInDownloads() == null) throw IOException("read the pending file name in Downloads")
        publish()
        nameInDownloads() ?: throw IOException("read the published file name in Downloads")
    }.getOrElse { failure ->
        runCatching(rollback).exceptionOrNull()?.let(failure::addSuppressed)
        throw failure
    }
