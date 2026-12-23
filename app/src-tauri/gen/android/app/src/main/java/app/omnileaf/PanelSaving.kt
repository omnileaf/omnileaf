package app.omnileaf

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

internal enum class PanelEnding(
    val status: String,
) {
    Picked("picked"),
    Cancelled("cancelled"),
    NameTaken("nameTaken"),
    Expired("expired"),
    Saved("saved"),
    Shared("shared"),
    Failed("failed"),
}

/** The document the reader made in the system's Save picker. */
internal interface PanelDocument {
    /** False when the picker handed over a file that already holds something, which the app never replaces. */
    fun isEmpty(): Boolean

    fun write(): OutputStream?

    fun read(): InputStream?

    fun delete()
}

/** Takes the document back unless it holds a file of someone else's by now. */
internal fun PanelDocument.deleteIfEmpty() {
    if (isEmpty()) delete()
}

/** Writes the approved bytes and reads them back, stopping and deleting the document as soon as [mayLeave] says no. */
internal fun savePanel(
    document: PanelDocument,
    png: ByteArray?,
    mayLeave: () -> Boolean,
): PanelEnding {
    if (!document.isEmpty()) return PanelEnding.NameTaken
    if (png == null || !mayLeave()) {
        document.delete()
        return PanelEnding.Expired
    }
    val transfer =
        saveVerified(
            png.size.toLong(),
            { RevocableBytes(png, mayLeave) },
            document::write,
            document::read,
            document::delete,
        )
    val isAllowed = mayLeave()
    return when {
        transfer == BackupTransfer.Copied && isAllowed -> {
            PanelEnding.Saved
        }

        transfer == BackupTransfer.Copied -> {
            document.delete()
            PanelEnding.Expired
        }

        else -> {
            if (isAllowed) PanelEnding.Failed else PanelEnding.Expired
        }
    }
}

/** Asks before each piece is read, so a save under way stops at the next piece once its preview is taken back. */
private class RevocableBytes(
    png: ByteArray,
    private val mayLeave: () -> Boolean,
) : InputStream() {
    private val bytes = png.inputStream()

    override fun read(): Int {
        checkMayLeave()
        return bytes.read()
    }

    override fun read(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        checkMayLeave()
        return bytes.read(buffer, offset, length)
    }

    private fun checkMayLeave() {
        if (!mayLeave()) throw IOException("the preview was taken back")
    }
}
