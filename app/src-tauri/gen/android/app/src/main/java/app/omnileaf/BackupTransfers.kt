package app.omnileaf

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

private const val EXTERNAL_STORAGE = "com.android.externalstorage.documents"
private const val PRIMARY_VOLUME = "primary"
private const val INTERNAL_STORAGE = "Internal storage"
private const val RAW_PATH = "raw:"

internal enum class PickedBackup {
    Cancelled,
    Failed,
    Ready,
}

/** Only a `content://` document the picker accepted is opened; anything else never reaches a provider stream. */
internal fun pickedBackup(
    accepted: Boolean,
    cancelled: Boolean,
    scheme: String?,
): PickedBackup =
    when {
        cancelled -> PickedBackup.Cancelled
        accepted && scheme == "content" -> PickedBackup.Ready
        else -> PickedBackup.Failed
    }

internal enum class BackupTransfer(
    val status: String,
) {
    Copied("copied"),
    TooLarge("tooLarge"),
    Failed("failed"),
}

/** A documents provider can throw anything, even an out-of-memory error, which must never escape the transfer thread. */
@Suppress("TooGenericExceptionCaught")
internal fun transferBackup(
    limit: Long,
    source: () -> InputStream?,
    destination: () -> OutputStream?,
): BackupTransfer =
    try {
        source()?.use { input ->
            destination()?.use { output -> copyBackup(input, output, limit) }
        } ?: BackupTransfer.Failed
    } catch (_: IOException) {
        BackupTransfer.Failed
    } catch (_: Throwable) {
        BackupTransfer.Failed
    }

private fun copyBackup(
    input: InputStream,
    output: OutputStream,
    limit: Long,
): BackupTransfer {
    val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
    var remaining = limit
    while (!Thread.currentThread().isInterrupted) {
        val read = input.read(buffer)
        if (read < 0) {
            output.flush()
            return BackupTransfer.Copied
        }
        if (read.toLong() > remaining) break
        output.write(buffer, 0, read)
        remaining -= read
    }
    return if (Thread.currentThread().isInterrupted) BackupTransfer.Failed else BackupTransfer.TooLarge
}

/** Copies a saved copy into the document the Save picker made, deleting that document whenever it opened but did not end up whole. */
internal fun exportBackup(
    limit: Long,
    source: () -> InputStream?,
    destination: () -> OutputStream?,
    discard: () -> Unit,
): BackupTransfer {
    var opened = false
    val transfer = transferBackup(limit, source) { destination()?.also { opened = true } }
    if (opened && transfer != BackupTransfer.Copied) discard()
    return transfer
}

/** Where Android says a saved copy went. */
internal data class SavedPlace(
    val provider: String?,
    val folder: String?,
)

/** The device's own storage names its volume and folders in the document id; another provider is named by its label alone. */
internal fun savedPlace(
    authority: String,
    documentId: String?,
    providerLabel: String?,
): SavedPlace {
    val path = documentId?.let(::pathIn)
    val folder = path?.substringBeforeLast('/', "")?.substringAfterLast('/')?.ifEmpty { null }
    val volume = documentId?.substringBefore(':')
    val provider = if (authority == EXTERNAL_STORAGE && volume == PRIMARY_VOLUME) INTERNAL_STORAGE else providerLabel
    return SavedPlace(provider, folder)
}

private fun pathIn(documentId: String): String? =
    when {
        documentId.startsWith(RAW_PATH) -> documentId.removePrefix(RAW_PATH)
        documentId.contains(':') -> documentId.substringAfter(':')
        else -> null
    }
