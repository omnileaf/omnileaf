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
) : PanelDocument {
    var wasOpenedToWrite = false
        private set
    val bytes: ByteArray?
        get() = content

    override fun isEmpty() = content?.isEmpty() ?: true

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
        assertTrue(document.wasOpenedToWrite)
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
        document.deleteIfEmpty()

        assertEquals(listOf(PanelEnding.NameTaken, PanelEnding.NameTaken), endings)
        assertFalse(document.wasOpenedToWrite)
        assertArrayEquals(other, document.bytes)
    }

    @Test
    fun givesBackADocumentTheReaderMadeAndDidNotUse() {
        val document = MemoryDocument()

        document.deleteIfEmpty()

        assertNull(document.bytes)
    }
}
