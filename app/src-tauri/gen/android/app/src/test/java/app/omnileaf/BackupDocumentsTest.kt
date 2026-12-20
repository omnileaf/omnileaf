package app.omnileaf

import org.junit.Assert.assertEquals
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
}
