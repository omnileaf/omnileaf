package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

private class MemoryDocument(
    private var content: ByteArray? = ByteArray(0),
) : PickedDocument {
    var wasOpenedToWrite = false
        private set
    var written = 0
        private set
    val bytes: ByteArray?
        get() = content

    override fun content() = if (content?.isNotEmpty() == true) DocumentContent.SOMETHING else DocumentContent.NOTHING

    override fun write(): OutputStream {
        wasOpenedToWrite = true
        content = ByteArray(0)
        return object : ByteArrayOutputStream() {
            override fun write(
                buffer: ByteArray,
                offset: Int,
                length: Int,
            ) {
                super.write(buffer, offset, length)
                content = toByteArray()
                written = size()
            }
        }
    }

    override fun read(): InputStream = ByteArrayInputStream(content ?: throw IOException("deleted"))

    override fun delete() {
        content = null
    }
}

class PanelSavingTest {
    private val png = ByteArray(3 * DEFAULT_BUFFER_SIZE) { it.toByte() }

    @Test
    fun writesExactlyTheApprovedBytes() {
        val document = MemoryDocument()

        val ending = savePanel(document, png) { true }

        assertEquals(PanelEnding.Saved, ending)
        assertArrayEquals(png, document.bytes)
    }

    @Test
    fun aQueuedSaveWritesNothingOnceThePreviewIsTakenBack() {
        val document = MemoryDocument()

        val ending = savePanel(document, png) { false }

        assertEquals(PanelEnding.Expired, ending)
        assertFalse(document.wasOpenedToWrite)
        assertNull(document.bytes)
    }

    @Test
    fun aPreviewTakenBackBeforeItsBytesWereReadLeavesNoDocument() {
        val document = MemoryDocument()

        val ending = savePanel(document, png = null) { true }

        assertEquals(PanelEnding.Expired, ending)
        assertFalse(document.wasOpenedToWrite)
        assertNull(document.bytes)
    }

    @Test
    fun aSaveUnderWayStopsAndIsDeletedOnceThePreviewIsTakenBack() {
        val document = MemoryDocument()
        var isLive = true
        val mayLeave = {
            isLive = isLive && document.bytes?.isEmpty() == true
            isLive
        }

        val ending = savePanel(document, png, mayLeave)

        assertEquals(PanelEnding.Expired, ending)
        assertTrue(document.written in 1 until png.size)
        assertNull(document.bytes)
    }

    @Test
    fun aSaveIsDeletedWhenThePreviewIsTakenBackAsItEnds() {
        val document = MemoryDocument()
        var asked = 0
        var askedInAll = 0
        savePanel(MemoryDocument(), png) {
            askedInAll++
            true
        }

        val ending = savePanel(document, png) { ++asked < askedInAll }

        assertEquals(PanelEnding.Expired, ending)
        assertNull(document.bytes)
    }

    @Test
    fun aSaveNeverReplacesOrDeletesAFileThatIsAlreadyThere() {
        val other = "another file".toByteArray()
        val document = MemoryDocument(other)

        val endings = listOf(savePanel(document, png) { true }, savePanel(document, png = null) { false })
        document.discard()

        assertEquals(listOf(PanelEnding.NameTaken, PanelEnding.NameTaken), endings)
        assertFalse(document.wasOpenedToWrite)
        assertArrayEquals(other, document.bytes)
    }

    @Test
    fun givesBackADocumentTheReaderMadeAndDidNotUse() {
        val document = MemoryDocument()

        document.discard()

        assertNull(document.bytes)
    }

    @Test
    fun aSaveNobodyWaitsForAnyMoreLeavesTheDocumentAlone() {
        val document = MemoryDocument()

        val ending = savePanel(document, png, SavePermission(isLive = { true }, isAwaited = { false }))

        assertEquals(PanelEnding.Failed, ending)
        assertFalse(document.wasOpenedToWrite)
        assertArrayEquals(ByteArray(0), document.bytes)
    }

    @Test
    fun aSaveThatStallsBeforeItOpensTheDocumentDoesNotOpenItLater() {
        val document = MemoryDocument()
        var asked = 0

        savePanel(document, png, SavePermission(isLive = { true }, isAwaited = { ++asked == 1 }))

        assertFalse(document.wasOpenedToWrite)
        assertArrayEquals(ByteArray(0), document.bytes)
    }

    @Test
    fun aSaveWhoseOpenStallsDoesNotUndoTheRetryAfterIt() {
        val document = MemoryDocument()
        val retried = MemoryDocument()
        var isAwaited = true
        val stalling =
            object : PickedDocument by document {
                override fun write(): OutputStream {
                    isAwaited = false
                    savePanel(retried, png) { true }
                    return ByteArrayOutputStream()
                }

                override fun read() = retried.read()

                override fun delete() = retried.delete()
            }

        savePanel(stalling, png, SavePermission(isLive = { true }, isAwaited = { isAwaited }))

        assertArrayEquals(png, retried.bytes)
    }

    @Test
    fun aSaveGivenUpHalfwayTakesItsOwnBytesBack() {
        val document = MemoryDocument()

        savePanel(document, png, SavePermission(isLive = { true }, isAwaited = { document.written == 0 }))

        assertTrue(document.written in 1 until png.size)
        assertNull(document.bytes)
    }

    @Test
    fun aDocumentThatCannotBeReadIsNeitherWrittenNorDeleted() {
        val unread = UnreadDocument()

        val endings = listOf(unread.picked(), savePanel(unread, png) { true }, savePanel(unread, png = null) { false })
        unread.discard()

        assertEquals(List(endings.size) { PanelEnding.PlaceRefused }, endings)
        assertEquals(emptyList<String>(), unread.changes)
    }
}

private fun savePanel(
    document: PickedDocument,
    png: ByteArray?,
    isLive: () -> Boolean,
) = savePanel(document, png, SavePermission(isLive))

private class UnreadDocument : PickedDocument {
    val changes = mutableListOf<String>()

    override fun content() = DocumentContent.UNKNOWN

    override fun write(): OutputStream {
        changes += "write"
        return ByteArrayOutputStream()
    }

    override fun read(): InputStream = throw IOException("offline")

    override fun delete() {
        changes += "delete"
    }
}
