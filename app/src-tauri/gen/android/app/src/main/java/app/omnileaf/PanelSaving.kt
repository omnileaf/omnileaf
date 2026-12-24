package app.omnileaf

import java.io.OutputStream

internal enum class PanelEnding(
    val status: String,
) {
    Picked("picked"),
    Cancelled("cancelled"),
    Expired("expired"),
    Saved("saved"),
    Shared("shared"),
    TooManyShares("tooManyShares"),
    PlaceRefused("placeRefused"),
    Failed("failed"),
}

/** What the reader picked, told apart before anything is written, since every document holds something afterwards. */
internal sealed interface PickedPanel {
    /** Nothing vouches that the reader agreed to replace what this may hold, so it is left alone. */
    data object Unknown : PickedPanel

    sealed interface Usable : PickedPanel {
        val document: PickedDocument
    }

    /** Made empty by the picker, so a save that does not stand deletes it. */
    data class Made(
        override val document: PickedDocument,
    ) : Usable

    /** A file the reader agreed to replace, which is never deleted. */
    data class Existing(
        override val document: PickedDocument,
    ) : Usable
}

/** Another app can stand in for the system's picker, so a file is replaced only through the kind of link that picker gives. */
internal fun PickedDocument.picked(isFromPicker: () -> Boolean): PickedPanel =
    when (content()) {
        DocumentContent.NOTHING -> PickedPanel.Made(this)
        DocumentContent.SOMETHING -> if (isFromPicker()) PickedPanel.Existing(this) else PickedPanel.Unknown
        DocumentContent.UNKNOWN -> PickedPanel.Unknown
    }

/** Takes back a document the reader made and did not use. */
internal fun PickedPanel.Usable.discard() {
    when (this) {
        is PickedPanel.Made -> if (document.content() == DocumentContent.NOTHING) document.delete()
        is PickedPanel.Existing -> Unit
    }
}

/** Whether the preview is still approved, and whether anyone still waits for this attempt to save it. */
internal class SavePermission(
    val isLive: () -> Boolean,
    val isAwaited: () -> Boolean = { true },
) {
    fun mayLeave(): Boolean = isAwaited() && isLive()
}

/** Writes the approved bytes and reads them back, stopping as soon as they may not leave, and never deletes a file that held something. */
internal fun savePanel(
    panel: PickedPanel.Usable,
    png: ByteArray?,
    permission: SavePermission,
): PanelEnding {
    val content = panel.document.content()
    val wasFilledSince = panel is PickedPanel.Made && content == DocumentContent.SOMETHING
    return when {
        content == DocumentContent.UNKNOWN -> {
            PanelEnding.PlaceRefused
        }

        wasFilledSince || !permission.isAwaited() -> {
            PanelEnding.Failed
        }

        png == null || !permission.isLive() -> {
            panel.discard()
            PanelEnding.Expired
        }

        else -> {
            fill(panel, png, permission)
        }
    }
}

private fun fill(
    panel: PickedPanel.Usable,
    png: ByteArray,
    permission: SavePermission,
): PanelEnding {
    val document = panel.document
    var hasWritten = false
    val bytes = { GuardedBytes(png.inputStream(), permission::mayLeave) { hasWritten = true } }
    val transfer =
        saveVerified(
            png.size.toLong(),
            bytes,
            { if (permission.mayLeave()) panel.open() else null },
            { if (document.isLargerThan(png)) null else document.read() },
            { panel.undo(permission, hasWritten) },
        )
    val isAllowed = permission.mayLeave()
    return when {
        transfer == BackupTransfer.Copied && isAllowed -> {
            PanelEnding.Saved
        }

        transfer == BackupTransfer.Copied -> {
            panel.undo(permission, hasWritten)
            PanelEnding.Expired
        }

        else -> {
            if (isAllowed) PanelEnding.Failed else PanelEnding.Expired
        }
    }
}

private fun PickedPanel.Usable.open(): OutputStream? =
    when (this) {
        is PickedPanel.Made -> document.write()
        is PickedPanel.Existing -> document.replace()
    }

/** A provider that did not empty the document leaves the end of what it held after the picture. */
private fun PickedDocument.isLargerThan(png: ByteArray): Boolean = size()?.let { it > png.size } == true

/** Empties a replaced file only of a picture that was taken back, and only while no later save may have written to it. */
private fun PickedPanel.Usable.undo(
    permission: SavePermission,
    hasWritten: Boolean,
) {
    val isAwaited = permission.isAwaited()
    when (this) {
        is PickedPanel.Made -> if (hasWritten || isAwaited) document.delete()
        is PickedPanel.Existing -> if (hasWritten && isAwaited && !permission.isLive()) reached { document.replace()?.close() }
    }
}

/** Takes back a save that ended after the reader was told it had failed. */
internal fun PickedPanel.Usable.undoLate() {
    when (this) {
        is PickedPanel.Made -> document.delete()
        is PickedPanel.Existing -> Unit
    }
}
