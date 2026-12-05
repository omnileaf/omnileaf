package app.omnileaf

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

internal enum class PickedBackup {
    Cancelled,
    Failed,
    Ready,
}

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

internal enum class BackupTransfer {
    Copied,
    TooLarge,
    Failed,
}

/** A document provider can throw anything, even an out-of-memory error, which must never escape the transfer thread. */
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
