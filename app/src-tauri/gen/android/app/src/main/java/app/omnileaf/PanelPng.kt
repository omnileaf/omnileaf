package app.omnileaf

import java.io.Closeable
import java.io.IOException
import java.io.InputStream

/** An approved picture, read a piece at a time because a whole one can be larger than the memory Android gives the app. */
internal interface PanelPng : Closeable {
    val size: Int

    /** Copies [length] bytes from [from] on into [buffer] at [offset], answering false when it could not. */
    fun copy(
        from: Int,
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Boolean

    fun inputStream(): InputStream = PanelPngBytes(this)
}

/** Reads from a picture without closing it, since a save reads it more than once. */
private class PanelPngBytes(
    private val png: PanelPng,
) : InputStream() {
    private var position = 0

    override fun read(): Int {
        val one = ByteArray(1)
        return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and BYTE
    }

    override fun read(
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Int {
        if (length == 0) return 0
        val piece = minOf(length, png.size - position)
        if (piece == 0) return -1
        if (!png.copy(position, buffer, offset, piece)) throw IOException("read a piece of a panel")
        position += piece
        return piece
    }

    private companion object {
        const val BYTE = 0xff
    }
}
