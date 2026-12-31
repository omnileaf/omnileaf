package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

class PanelPngTest {
    private val bytes = ByteArray(2 * DEFAULT_BUFFER_SIZE + 5) { it.toByte() }

    @Test
    fun readsEveryByteInPiecesAndEachTimeFromTheStart() {
        val png = PanelBytes(bytes)

        assertArrayEquals(bytes, png.inputStream().readBytes())
        assertArrayEquals(bytes, png.inputStream().readBytes())
    }

    @Test
    fun readsOneByteAsANumberAndSaysWhenNoneIsLeft() {
        val read = PanelBytes(byteArrayOf(-1)).inputStream()

        assertEquals(listOf(255, -1), listOf(read.read(), read.read()))
    }

    @Test
    fun aPieceThatCannotBeCopiedIsAnErrorAndNeverTheEnd() {
        val broken =
            object : PanelPng {
                override val size = 1

                override fun copy(
                    from: Int,
                    buffer: ByteArray,
                    offset: Int,
                    length: Int,
                ) = false

                override fun close() = Unit
            }

        assertThrows(IOException::class.java) { broken.inputStream().readBytes() }
    }
}
