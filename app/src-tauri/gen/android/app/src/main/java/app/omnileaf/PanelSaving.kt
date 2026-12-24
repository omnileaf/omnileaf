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

    /** The file the reader agreed to replace was emptied, and the picture is not in it. */
    OldFileGone("oldFileGone"),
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

/** Whether the file the reader agreed to replace still holds what it held, which outlives a save nobody waits for. */
internal class OldFile {
    private var isLeftAlone = false

    @get:Synchronized
    var isGone = false
        private set

    /** Answers false once the save was given up, so no file is emptied after the reader was told it is whole. */
    @Synchronized
    fun mayGo(): Boolean {
        if (!isLeftAlone) isGone = true
        return isGone
    }

    @Synchronized
    fun found(holdsSomething: Boolean) {
        if (!isLeftAlone) isGone = !holdsSomething
    }

    @Synchronized
    fun endingOnceGivenUp(): PanelEnding {
        isLeftAlone = true
        return if (isGone) PanelEnding.OldFileGone else PanelEnding.Failed
    }
}

/** Writes the approved bytes and reads them back, finishing a file once it was emptied, and never deletes one that held something. */
internal fun savePanel(
    panel: PickedPanel.Usable,
    png: ByteArray?,
    permission: SavePermission,
    older: OldFile = OldFile(),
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
            fill(panel, png, permission, older)
        }
    }
}

private fun fill(
    panel: PickedPanel.Usable,
    png: ByteArray,
    permission: SavePermission,
    older: OldFile,
): PanelEnding {
    var hasWritten = false
    val mayGoOn = { if (older.isGone) permission.isAwaited() else permission.mayLeave() }
    val bytes = { GuardedBytes(png.inputStream(), mayGoOn) { hasWritten = true } }
    val transfer =
        saveVerified(
            png.size.toLong(),
            bytes,
            { if (permission.mayLeave()) panel.open(permission, older) else null },
            panel.document::read,
            { panel.undo(png, permission, hasWritten) },
        )
    val isAllowed = mayGoOn()
    return when {
        transfer == BackupTransfer.Copied && isAllowed -> {
            PanelEnding.Saved
        }

        older.isGone -> {
            PanelEnding.OldFileGone
        }

        transfer == BackupTransfer.Copied -> {
            panel.undo(png, permission, hasWritten)
            PanelEnding.Expired
        }

        else -> {
            if (isAllowed) PanelEnding.Failed else PanelEnding.Expired
        }
    }
}

private fun PickedPanel.Usable.open(
    permission: SavePermission,
    older: OldFile,
): OutputStream? =
    when (this) {
        is PickedPanel.Made -> document.write()
        is PickedPanel.Existing -> document.replace(permission, older)
    }

/** Reads a file that was not opened, since a provider can refuse to empty it, or empty it just by opening it. */
private fun PickedDocument.replace(
    permission: SavePermission,
    older: OldFile,
): OutputStream? {
    val opened = reached { replace { permission.mayLeave() && older.mayGo() } }
    if (opened == null) stillHolds()?.let(older::found)
    return opened
}

/** Null where neither is sure: a listed size can be stale, and a read can end at once because the provider failed. */
private fun PickedDocument.stillHolds(): Boolean? {
    val hasBytes = reached { read()?.use { it.read() >= 0 } }
    val isEmpty = content() == DocumentContent.NOTHING || (hasBytes == false && isEmptyFile())
    return if (isEmpty) false else hasBytes?.takeIf { it }
}

/** Takes back a document the picker made; a file the reader agreed to replace keeps whatever it holds. */
private fun PickedPanel.Usable.undo(
    png: ByteArray,
    permission: SavePermission,
    hasWritten: Boolean,
) {
    if (this is PickedPanel.Made) {
        val isOwn = permission.isAwaited() || (hasWritten && document.holdsOnlyTheStartOf(png))
        if (isOwn) document.delete()
    }
}

/** Once nobody waits, a retry may have filled the document through another address, with the same picture or another. */
private fun PickedDocument.holdsOnlyTheStartOf(png: ByteArray): Boolean {
    val length = reached { read()?.use { lengthOfStart(png.inputStream(), it) } }
    return length != null && length < png.size && length == size()
}
