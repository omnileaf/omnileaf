package app.omnileaf

import java.io.InputStream

private const val TELLING_EVERY_MS = 250L

/** Counts the bytes of a copy as they arrive and tells the count a few times a second at most, and once more at the end. */
internal class CopyProgress(
    private val now: () -> Long,
    private val tell: (Long) -> Unit,
) {
    fun counting(bytes: InputStream): InputStream = CountedBytes(bytes)

    private inner class CountedBytes(
        private val bytes: InputStream,
    ) : InputStream() {
        private var arrived = 0L
        private var toldAt = now()

        override fun read(): Int = bytes.read().also { count(if (it < 0) it else 1) }

        override fun read(
            buffer: ByteArray,
            offset: Int,
            length: Int,
        ): Int = bytes.read(buffer, offset, length).also(::count)

        override fun close() = bytes.close()

        private fun count(read: Int) {
            if (read > 0) arrived += read
            val time = now()
            if (read < 0 || time - toldAt >= TELLING_EVERY_MS) {
                toldAt = time
                tell(arrived)
            }
        }
    }
}
