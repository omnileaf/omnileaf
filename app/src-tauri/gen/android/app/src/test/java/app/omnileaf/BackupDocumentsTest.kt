package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BackupDocumentsTest {
    private val neverWritten: () -> Put = { error("a document that can't hold backups is never written") }

    @Test
    fun `a provider that makes no document is tried again rather than shut out`() {
        assertEquals(Put.Failed, decidePut(Creation.FAILED, holdsBackups = { true }, write = neverWritten))
    }

    @Test
    fun `a provider that refuses to make documents for good can't hold backups`() {
        assertEquals(Put.Refused, decidePut(Creation.REFUSED, holdsBackups = { true }, write = neverWritten))
    }

    @Test
    fun `a document lacking the write or rename capability can't hold backups`() {
        assertEquals(Put.Refused, decidePut(Creation.MADE, holdsBackups = { false }, write = neverWritten))
    }

    @Test
    fun `a document that can hold backups answers what its write did`() {
        assertEquals(Put.Failed, decidePut(Creation.MADE, holdsBackups = { true }, write = { Put.Failed }))
        assertEquals(Put.Refused, decidePut(Creation.MADE, holdsBackups = { true }, write = { Put.Refused }))
    }

    @Test
    fun `reads the start of a file and fails a read cut short of its listed size`() {
        val backup = byteArrayOf(1, 2, 3)

        assertArrayEquals(backup, startOf(backup.inputStream(), limit = 4, listedSize = 3))
        assertArrayEquals(byteArrayOf(1, 2), startOf(backup.inputStream(), limit = 2, listedSize = 3))
        assertArrayEquals(backup, startOf(backup.inputStream(), limit = 4, listedSize = null))
        assertNull(startOf(backup.inputStream(), limit = 9, listedSize = 8))
        assertNull(startOf(byteArrayOf().inputStream(), limit = 4, listedSize = 3))
    }

    @Test
    fun `lists a file as its size, when the provider tells one, and its name`() {
        assertEquals("3/copy.omnileaf-backup", listed(3, "copy.omnileaf-backup"))
        assertEquals("/a/b", listed(null, "a/b"))
        assertEquals("/copy", listed(-1, "copy"))
    }

    @Test
    fun `undoes a rename that gave the backup another name`() {
        var undone = 0

        assertEquals(RENAMED, settleRename("copy", "copy") { undone++ })
        assertEquals(RENAMED, settleRename(null, "copy") { undone++ })
        assertEquals(0, undone)
        assertEquals(NOT_RENAMED, settleRename("copy (1)", "copy") { undone++ })
        assertEquals(1, undone)
    }
}
