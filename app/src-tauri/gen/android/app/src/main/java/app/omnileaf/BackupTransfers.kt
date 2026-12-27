package app.omnileaf

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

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
    Cancelled("cancelled"),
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

/** Copies a saved copy into the Save picker's document and reads it back, keeping the document only when it holds exactly the copy. */
internal fun saveVerified(
    limit: Long,
    source: () -> InputStream?,
    destination: () -> OutputStream?,
    readBack: () -> InputStream?,
    discard: () -> Unit,
): BackupTransfer {
    val transfer = transferBackup(limit, source, destination)
    val verified = transfer == BackupTransfer.Copied && sameBytes(source, readBack)
    if (!verified) discard()
    return when {
        verified -> BackupTransfer.Copied
        transfer == BackupTransfer.Copied -> BackupTransfer.Failed
        else -> transfer
    }
}

/** A provider that cuts, pads or changes a file fails here like any other read, never as a copy that matched. */
@Suppress("TooGenericExceptionCaught")
internal fun sameBytes(
    expected: () -> InputStream?,
    found: () -> InputStream?,
): Boolean =
    try {
        expected()?.use { left -> found()?.use { right -> sameStreams(left, right) } } ?: false
    } catch (_: Throwable) {
        false
    }

/** Compares a buffer at a time, so checking a backup never holds a second copy of it. */
internal fun sameStreams(
    left: InputStream,
    right: InputStream,
): Boolean {
    val leftBuffer = ByteArray(DEFAULT_BUFFER_SIZE)
    val rightBuffer = ByteArray(DEFAULT_BUFFER_SIZE)
    while (true) {
        val read = filled(left, leftBuffer, leftBuffer.size)
        val alsoRead = filled(right, rightBuffer, read.coerceAtLeast(1))
        if (read == 0) return alsoRead == 0
        if (alsoRead != read || !leftBuffer.copyOf(read).contentEquals(rightBuffer.copyOf(read))) return false
    }
}

/** How much [found] holds when it is the start of [whole], or null when it differs from it. */
internal fun lengthOfStart(
    whole: InputStream,
    found: InputStream,
): Long? {
    val wholeBuffer = ByteArray(DEFAULT_BUFFER_SIZE)
    val foundBuffer = ByteArray(DEFAULT_BUFFER_SIZE)
    var length = 0L
    while (true) {
        val read = filled(found, foundBuffer, foundBuffer.size)
        if (read == 0) return length
        if (filled(whole, wholeBuffer, read) != read || !wholeBuffer.copyOf(read).contentEquals(foundBuffer.copyOf(read))) return null
        length += read
    }
}

/** Reads until [length] bytes are in [buffer] or the stream ends, since one read may return fewer. */
internal fun filled(
    stream: InputStream,
    buffer: ByteArray,
    length: Int,
): Int {
    var total = 0
    while (total < length) {
        val read = stream.read(buffer, total, length - total)
        if (read < 0) break
        total += read
    }
    return total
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
