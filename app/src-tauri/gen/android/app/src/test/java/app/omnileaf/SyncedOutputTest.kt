package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.SyncFailedException

class SyncedOutputTest {
    private val backup = byteArrayOf(1, 2, 3)
    private val events = mutableListOf<String>()
    private val stored =
        object : ByteArrayOutputStream() {
            override fun close() {
                events += "closed"
            }
        }

    private fun transfer(
        fileSize: Long,
        sync: () -> Unit,
    ) = transferBackup(Long.MAX_VALUE, backup::inputStream) { syncedOutput(stored, fileSize, sync) }

    @Test
    fun `a file is synced with all its bytes before it closes`() {
        val ending = transfer(fileSize = 0) { events += "synced ${stored.size()}" }

        assertEquals(BackupTransfer.Copied, ending)
        assertEquals(listOf("synced 3", "closed"), events)
    }

    @Test
    fun `a file that cannot be synced fails the transfer and is closed`() {
        assertEquals(BackupTransfer.Failed, transfer(fileSize = 0) { throw SyncFailedException("card pulled") })
        assertEquals(listOf("closed"), events)
    }

    @Test
    fun `a pipe is never synced`() {
        assertEquals(BackupTransfer.Copied, transfer(fileSize = -1) { throw SyncFailedException("a pipe") })
        assertEquals(listOf("closed"), events)
    }
}
