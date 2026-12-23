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
    TooManyShares("tooManyShares"),
    Failed("failed"),
}

/** What a picked document is known to hold; only one known to hold nothing is ever written to or deleted. */
internal enum class PanelContent {
    NOTHING,
    SOMETHING,

    /** The provider could not be read, so the document may be a file of someone else's. */
    UNKNOWN,
}

/** The document the reader made, or an existing one they tapped, in the system's Save picker. */
internal interface PanelDocument {
    fun content(): PanelContent

    fun write(): OutputStream?

    fun read(): InputStream?

    fun delete()
}

internal fun PanelDocument.picked(): PanelEnding =
    when (content()) {
        PanelContent.NOTHING -> PanelEnding.Picked
        PanelContent.SOMETHING -> PanelEnding.NameTaken
        PanelContent.UNKNOWN -> PanelEnding.Failed
    }

/** Takes back a document the reader made and did not use. */
internal fun PanelDocument.discard() {
    when (content()) {
        PanelContent.NOTHING -> delete()
        PanelContent.SOMETHING, PanelContent.UNKNOWN -> Unit
    }
}

internal fun savePanel(
    document: PanelDocument,
    png: ByteArray?,
    mayLeave: () -> Boolean,
): PanelEnding {
    val picked = document.picked()
    return if (picked == PanelEnding.Picked) fill(document, png, mayLeave) else picked
}

/** Writes the approved bytes into an empty document and reads them back, stopping and deleting it as soon as [mayLeave] says no. */
private fun fill(
    document: PanelDocument,
    png: ByteArray?,
    mayLeave: () -> Boolean,
): PanelEnding {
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
