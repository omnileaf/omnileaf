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
    PlaceRefused("placeRefused"),
    Failed("failed"),
}

/** What a picked document is known to hold; only one known to hold nothing is ever written to or deleted. */
internal enum class PanelContent {
    NOTHING,
    SOMETHING,

    /** The provider does not say, so the document may be a file of someone else's. */
    UNKNOWN,
}

/** The document the reader made, or an existing one they tapped, in the system's Save picker. */
internal interface PanelDocument {
    fun content(): PanelContent

    /** Opens the document without emptying it, so an open that comes late cannot undo a save made since. */
    fun write(): OutputStream?

    fun read(): InputStream?

    fun delete()
}

internal fun PanelDocument.picked(): PanelEnding =
    when (content()) {
        PanelContent.NOTHING -> PanelEnding.Picked
        PanelContent.SOMETHING -> PanelEnding.NameTaken
        PanelContent.UNKNOWN -> PanelEnding.PlaceRefused
    }

/** Takes back a document the reader made and did not use. */
internal fun PanelDocument.discard() {
    when (content()) {
        PanelContent.NOTHING -> delete()
        PanelContent.SOMETHING, PanelContent.UNKNOWN -> Unit
    }
}

/** Whether the preview is still approved, and whether anyone still waits for this attempt to save it. */
internal class SavePermission(
    val isLive: () -> Boolean,
    val isAwaited: () -> Boolean = { true },
) {
    fun mayLeave(): Boolean = isAwaited() && isLive()
}

internal fun savePanel(
    document: PanelDocument,
    png: ByteArray?,
    permission: SavePermission,
): PanelEnding {
    val picked = document.picked()
    return when {
        picked != PanelEnding.Picked -> picked
        !permission.isAwaited() -> PanelEnding.Failed
        else -> fill(document, png, permission)
    }
}

/** Writes the approved bytes into an empty document and reads them back, stopping and deleting it as soon as they may not leave. */
private fun fill(
    document: PanelDocument,
    png: ByteArray?,
    permission: SavePermission,
): PanelEnding {
    if (png == null || !permission.isLive()) {
        document.delete()
        return PanelEnding.Expired
    }
    var hasWritten = false
    val bytes = { RevocableBytes(png, permission) { hasWritten = true } }
    val transfer =
        saveVerified(
            png.size.toLong(),
            bytes,
            { if (permission.mayLeave()) document.write() else null },
            document::read,
            { if (hasWritten || permission.isAwaited()) document.delete() },
        )
    val isAllowed = permission.mayLeave()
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
    private val permission: SavePermission,
    private val onHandedOver: () -> Unit,
) : InputStream() {
    private val bytes = png.inputStream()

    override fun read(): Int {
        handOver()
        return bytes.read()
    }

    override fun read(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        handOver()
        return bytes.read(buffer, offset, length)
    }

    private fun handOver() {
        if (!permission.mayLeave()) throw IOException("the preview was taken back")
        onHandedOver()
    }
}
