package app.omnileaf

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

internal fun PickedDocument.picked(): PanelEnding =
    when (content()) {
        DocumentContent.NOTHING -> PanelEnding.Picked
        DocumentContent.SOMETHING -> PanelEnding.NameTaken
        DocumentContent.UNKNOWN -> PanelEnding.PlaceRefused
    }

/** Takes back a document the reader made and did not use. */
internal fun PickedDocument.discard() {
    when (content()) {
        DocumentContent.NOTHING -> delete()
        DocumentContent.SOMETHING, DocumentContent.UNKNOWN -> Unit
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
    document: PickedDocument,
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
    document: PickedDocument,
    png: ByteArray?,
    permission: SavePermission,
): PanelEnding {
    if (png == null || !permission.isLive()) {
        document.delete()
        return PanelEnding.Expired
    }
    var hasWritten = false
    val bytes = { GuardedBytes(png.inputStream(), permission::mayLeave) { hasWritten = true } }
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
