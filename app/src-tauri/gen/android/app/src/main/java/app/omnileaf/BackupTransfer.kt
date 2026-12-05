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
    } catch (_: SecurityException) {
        BackupTransfer.Failed
    } catch (_: IllegalArgumentException) {
        BackupTransfer.Failed
    } catch (_: IllegalStateException) {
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
): BackupTransfer = transferBackup(limit, source, destination).also { if (it != BackupTransfer.Copied) discard() }
