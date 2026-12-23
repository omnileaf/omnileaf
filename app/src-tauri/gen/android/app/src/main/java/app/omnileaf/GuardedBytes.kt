package app.omnileaf

import java.io.IOException
import java.io.InputStream

/** Asks before each piece is read, so a save under way stops at the next piece once its bytes may no longer be written. */
internal class GuardedBytes(
    private val bytes: InputStream,
    private val mayLeave: () -> Boolean,
    private val onHandedOver: () -> Unit = {},
) : InputStream() {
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

    override fun close() = bytes.close()

    private fun handOver() {
        if (!mayLeave()) throw IOException("the bytes may no longer be written")
        onHandedOver()
    }
}
