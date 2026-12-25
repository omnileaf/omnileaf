package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayOutputStream

class CopyProgressTest {
    private val source = ByteArray(5) { it.toByte() }

    @Test
    fun `the count is told a few times a second and once more at the end`() {
        var time = 0L
        val told = mutableListOf<Long>()
        val counted = CopyProgress({ time }, told::add).counting(source.inputStream())

        repeat(source.size) {
            time += 100
            counted.read()
        }
        val beforeTheEnd = told.toList()
        counted.read()

        assertEquals(listOf(3L), beforeTheEnd)
        assertEquals(listOf(3L, 5L), told)
    }

    @Test
    fun `counting changes nothing about the copy`() {
        val told = mutableListOf<Long>()
        val kept = ByteArrayOutputStream()
        val progress = CopyProgress({ 0 }, told::add)

        val copied = transferBackup(source.size.toLong(), { progress.counting(source.inputStream()) }, { kept })

        assertEquals(BackupTransfer.Copied, copied)
        assertArrayEquals(source, kept.toByteArray())
        assertEquals(listOf(source.size.toLong()), told)
    }
}
