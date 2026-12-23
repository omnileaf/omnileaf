package app.omnileaf

import java.io.OutputStream

/** Closes only once the bytes would outlive a power cut or a pulled card, since a read back can come from memory. */
private class SyncedOutput(
    private val output: OutputStream,
    private val sync: () -> Unit,
) : OutputStream() {
    override fun write(value: Int) = output.write(value)

    override fun write(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ) = output.write(buffer, offset, length)

    override fun flush() = output.flush()

    override fun close() =
        output.use {
            it.flush()
            sync()
        }
}

/** A regular file is synced as it closes; a pipe, whose [fileSize] is negative, has no storage of its own to sync. */
internal fun syncedOutput(
    output: OutputStream,
    fileSize: Long,
    sync: () -> Unit,
): OutputStream = if (fileSize < 0) output else SyncedOutput(output, sync)
