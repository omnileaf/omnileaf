package app.omnileaf.testcloud

import android.database.Cursor
import android.database.MatrixCursor
import android.os.CancellationSignal
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import android.system.ErrnoException
import android.system.OsConstants
import java.io.File
import java.io.FileNotFoundException
import java.io.RandomAccessFile
import java.util.concurrent.ConcurrentHashMap
import kotlin.experimental.inv

private const val TOP = "top"
private const val PARTIAL = ".partial"
private const val SAVED_MEANWHILE = "saved by hand meanwhile"
private const val FILE_FLAGS = Document.FLAG_SUPPORTS_WRITE or Document.FLAG_SUPPORTS_RENAME or Document.FLAG_SUPPORTS_DELETE
private val ROOT_COLUMNS =
    arrayOf(Root.COLUMN_ROOT_ID, Root.COLUMN_TITLE, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_FLAGS, Root.COLUMN_ICON)
private val DOCUMENT_COLUMNS =
    arrayOf(
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_FLAGS,
    )

class FirstCloud : TestCloud("first", "Cloud shelf")

class SecondCloud : TestCloud("second", "Other cloud shelf")

/** One folder of files, whose bytes the app only gets by asking this process for each piece. */
abstract class TestCloud(
    private val cloud: String,
    private val title: String,
) : DocumentsProvider() {
    private val app get() = checkNotNull(context)
    private val moods by lazy { CloudMoods(app, cloud) }
    private val folder by lazy { CloudFolder(File(app.filesDir, "$cloud.cloud").apply { mkdirs() }, title) }

    private val unnamed: MutableSet<String> = ConcurrentHashMap.newKeySet()

    override fun onCreate() = true

    override fun queryRoots(projection: Array<String>?): Cursor =
        MatrixCursor(projection ?: ROOT_COLUMNS).apply {
            newRow()
                .add(Root.COLUMN_ROOT_ID, cloud)
                .add(Root.COLUMN_TITLE, title)
                .add(Root.COLUMN_DOCUMENT_ID, TOP)
                .add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_IS_CHILD or Root.FLAG_SUPPORTS_CREATE)
                .add(Root.COLUMN_ICON, android.R.drawable.ic_menu_upload)
        }

    override fun queryDocument(
        documentId: String,
        projection: Array<String>?,
    ): Cursor {
        val isAskedForName = projection.contentEquals(arrayOf(Document.COLUMN_DISPLAY_NAME))
        if (isAskedForName && unnamed.remove(documentId)) moods.waitOut(Mood.NAMES_LATE)
        return folder.listing(listOf(folder.existing(documentId)), projection)
    }

    override fun queryChildDocuments(
        parentDocumentId: String,
        projection: Array<String>?,
        sortOrder: String?,
    ): Cursor = folder.listing(folder.children(), projection)

    override fun isChildDocument(
        parentDocumentId: String,
        documentId: String,
    ) = parentDocumentId == TOP

    override fun createDocument(
        parentDocumentId: String,
        mimeType: String,
        displayName: String,
    ): String {
        if (moods.now() == Mood.NAMES_LATE) unnamed.add(displayName)
        folder.file(displayName).createNewFile()
        return displayName
    }

    override fun renameDocument(
        documentId: String,
        displayName: String,
    ): String {
        val wanted = folder.file(displayName)
        if (moods.now() == Mood.TAKES_NAMES && !displayName.endsWith(PARTIAL)) wanted.writeText(SAVED_MEANWHILE)
        val given = if (wanted.exists()) folder.file("$displayName (1)") else wanted
        check(folder.existing(documentId).renameTo(given))
        return given.name
    }

    override fun deleteDocument(documentId: String) {
        folder.existing(documentId).delete()
    }

    override fun openDocument(
        documentId: String,
        mode: String,
        signal: CancellationSignal?,
    ): ParcelFileDescriptor {
        val served = HandlerThread("$cloud cloud").apply { start() }
        val access = ParcelFileDescriptor.parseMode(mode) and ParcelFileDescriptor.MODE_READ_WRITE
        val file = ServedFile(RandomAccessFile(folder.existing(documentId), "rw"), moods, served)
        return app.getSystemService(StorageManager::class.java).openProxyFileDescriptor(access, file, Handler(served.looper))
    }
}

private class CloudFolder(
    private val folder: File,
    private val title: String,
) {
    fun file(name: String) = File(folder, name)

    fun existing(documentId: String): File {
        val file = if (documentId == TOP) folder else file(documentId)
        return file.takeIf { it.exists() } ?: throw FileNotFoundException(documentId)
    }

    fun listing(
        documents: List<File>,
        columns: Array<String>?,
    ) = MatrixCursor(columns ?: DOCUMENT_COLUMNS).apply { documents.forEach { newRow().tell(it, it == folder) } }

    fun children(): List<File> = folder.listFiles().orEmpty().toList()

    private fun MatrixCursor.RowBuilder.tell(
        document: File,
        isFolder: Boolean,
    ) = add(Document.COLUMN_DOCUMENT_ID, if (isFolder) TOP else document.name)
        .add(Document.COLUMN_DISPLAY_NAME, if (isFolder) title else document.name)
        .add(Document.COLUMN_MIME_TYPE, if (isFolder) Document.MIME_TYPE_DIR else "application/octet-stream")
        .add(Document.COLUMN_SIZE, document.length())
        .add(Document.COLUMN_LAST_MODIFIED, document.lastModified())
        .add(Document.COLUMN_FLAGS, if (isFolder) Document.FLAG_DIR_SUPPORTS_CREATE else FILE_FLAGS)
}

private class ServedFile(
    private val file: RandomAccessFile,
    private val moods: CloudMoods,
    private val served: HandlerThread,
) : ProxyFileDescriptorCallback() {
    override fun onGetSize(): Long = file.length()

    override fun onRead(
        offset: Long,
        size: Int,
        data: ByteArray,
    ): Int {
        moods.waitOutSilence()
        file.seek(offset)
        var count = 0
        while (count < size) {
            val read = file.read(data, count, size - count)
            if (read < 0) break
            count += read
        }
        return count
    }

    override fun onWrite(
        offset: Long,
        size: Int,
        data: ByteArray,
    ): Int {
        moods.waitOutSilence()
        file.seek(offset)
        file.write(data, 0, size)
        if (offset == 0L && moods.now() == Mood.CHANGES_BYTES) {
            file.seek(0)
            file.write(byteArrayOf(data[0].inv()))
        }
        return size
    }

    override fun onFsync() {
        moods.waitOutSilence()
        if (moods.now() == Mood.CANNOT_SYNC) throw ErrnoException("fsync", OsConstants.EIO)
        file.fd.sync()
    }

    override fun onRelease() {
        file.close()
        served.quitSafely()
    }
}
