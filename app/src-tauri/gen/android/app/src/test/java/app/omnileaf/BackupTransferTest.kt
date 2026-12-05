package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream

class BackupTransferTest {
    @Test
    fun `cancel and malformed success never open provider streams`() {
        assertEquals(PickedBackup.Cancelled, pickedBackup(false, true, null))
        assertEquals(PickedBackup.Failed, pickedBackup(true, false, null))
        assertEquals(PickedBackup.Failed, pickedBackup(true, false, "file"))
        assertEquals(PickedBackup.Ready, pickedBackup(true, false, "content"))
        assertEquals(PickedBackup.Failed, pickedBackup(false, false, "content"))
    }

    @Test
    fun `exactly the limit is copied and an oversized transfer never exceeds it`() {
        val source = byteArrayOf(1, 2, 3)
        val kept = ByteArrayOutputStream()
        assertEquals(BackupTransfer.Copied, transferBackup(3, { source.inputStream() }, { kept }))
        assertArrayEquals(source, kept.toByteArray())

        val rejected = ByteArrayOutputStream()
        assertEquals(BackupTransfer.TooLarge, transferBackup(2, { source.inputStream() }, { rejected }))
        assertEquals(0, rejected.size())
    }

    @Test
    fun `partial writes and close failures report failure`() {
        val partial =
            object : OutputStream() {
                var written = 0

                override fun write(value: Int) {
                    if (written == 1) throw IOException("provider details")
                    written++
                }
            }
        val brokenClose =
            object : ByteArrayOutputStream() {
                override fun close() = throw IOException("close failed")
            }
        assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1, 2).inputStream() }, { partial }))
        assertEquals(1, partial.written)
        assertEquals(BackupTransfer.Failed, transferBackup(3, { ByteArrayInputStream(byteArrayOf(1)) }, { brokenClose }))
    }

    @Test
    fun `missing or refused provider streams report failure`() {
        assertEquals(BackupTransfer.Failed, transferBackup(3, { null }, { ByteArrayOutputStream() }))
        assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1).inputStream() }, { null }))
        assertEquals(
            BackupTransfer.Failed,
            transferBackup(3, { throw SecurityException("provider details") }, { ByteArrayOutputStream() }),
        )
    }

    @Test
    fun `an export that does not finish discards the chosen document`() {
        var discarded = 0
        val discard: () -> Unit = { discarded++ }
        val source = byteArrayOf(1, 2, 3)

        assertEquals(BackupTransfer.Copied, exportBackup(3, { source.inputStream() }, { ByteArrayOutputStream() }, discard))
        assertEquals(0, discarded)
        assertEquals(BackupTransfer.TooLarge, exportBackup(2, { source.inputStream() }, { ByteArrayOutputStream() }, discard))
        assertEquals(1, discarded)
        val brokenWrite =
            object : OutputStream() {
                override fun write(value: Int) = throw IOException("provider details")
            }
        assertEquals(BackupTransfer.Failed, exportBackup(3, { source.inputStream() }, { brokenWrite }, discard))
        assertEquals(2, discarded)
    }

    @Test
    fun `a provider throwing any runtime exception on read or write reports failure`() {
        val thrown = listOf(UnsupportedOperationException("provider"), NullPointerException("provider"), RuntimeException("provider"))
        for (exception in thrown) {
            assertEquals(BackupTransfer.Failed, transferBackup(3, { throw exception }, { ByteArrayOutputStream() }))
            assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1).inputStream() }, { throw exception }))
            val failingWrite =
                object : OutputStream() {
                    override fun write(value: Int) = throw exception
                }
            assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1).inputStream() }, { failingWrite }))
        }
    }

    @Test
    fun `an export keeps the chosen document when it never opened for writing`() {
        var discarded = 0
        val discard: () -> Unit = { discarded++ }
        val source = byteArrayOf(1, 2, 3)

        assertEquals(BackupTransfer.Failed, exportBackup(3, { source.inputStream() }, { throw SecurityException("refused") }, discard))
        assertEquals(BackupTransfer.Failed, exportBackup(3, { null }, { ByteArrayOutputStream() }, discard))
        assertEquals(0, discarded)
    }

    @Test
    fun `an export that runs out of memory reports failure and discards the document`() {
        var discarded = 0
        val outOfMemory =
            object : OutputStream() {
                override fun write(value: Int) = throw OutOfMemoryError("provider")
            }

        val transfer = exportBackup(3, { byteArrayOf(1).inputStream() }, { outOfMemory }, { discarded++ })

        assertEquals(BackupTransfer.Failed, transfer)
        assertEquals(1, discarded)
    }
}
