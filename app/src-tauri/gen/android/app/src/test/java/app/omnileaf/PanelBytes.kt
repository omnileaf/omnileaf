package app.omnileaf

/** A picture held in memory, which counts how often it was closed. */
internal class PanelBytes(
    val bytes: ByteArray,
) : PanelPng {
    var closed = 0
        private set

    override val size = bytes.size

    override fun copy(
        from: Int,
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Boolean {
        check(closed == 0) { "read after it was closed" }
        bytes.copyInto(buffer, offset, from, from + length)
        return true
    }

    override fun close() {
        closed++
    }
}
