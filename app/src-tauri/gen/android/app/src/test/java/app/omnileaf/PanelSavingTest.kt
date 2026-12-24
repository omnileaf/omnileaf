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
    private val isEmptiedToReplace: Boolean = true,
    private val listedSize: (Int) -> Long? = { it.toLong() },
) : PickedDocument {
    val changes = mutableListOf<String>()
    var written = 0
        private set
    val bytes: ByteArray?
        get() = content

    override fun content() = if (content?.isNotEmpty() == true) DocumentContent.SOMETHING else DocumentContent.NOTHING

    override fun size() = listedSize(content?.size ?: 0)

    override fun write(): OutputStream {
        changes += "write"
        return output()
    }

    override fun replace(): OutputStream {
        changes += "replace"
        if (isEmptiedToReplace) content = ByteArray(0)
        return output()
    }

    private fun output(): OutputStream {
        val held = content ?: throw IOException("deleted")
        return object : ByteArrayOutputStream() {
            override fun write(
                buffer: ByteArray,
                offset: Int,
                length: Int,
            ) {
                super.write(buffer, offset, length)
                content = toByteArray() + held.drop(size())
                written = size()
            }
        }
    }

    override fun read(): InputStream = ByteArrayInputStream(content ?: throw IOException("deleted"))

    override fun delete() {
        changes += "delete"
        content = null
    }
}

class PanelSavingTest {
    private val png = ByteArray(3 * DEFAULT_BUFFER_SIZE) { it.toByte() }
    private val older = ByteArray(png.size + 1) { 1 }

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
        assertFalse("write" in document.changes)
        assertNull(document.bytes)
    }

    @Test
    fun aPreviewTakenBackBeforeItsBytesWereReadLeavesNoDocument() {
        val document = MemoryDocument()

        val ending = savePanel(document, png = null) { true }

        assertEquals(PanelEnding.Expired, ending)
        assertFalse("write" in document.changes)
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
    fun aFileTheReaderPickedIsEmptiedAndHoldsExactlyTheApprovedBytes() {
        val document = MemoryDocument(older)

        val ending = savePanel(document, png) { true }

        assertEquals(PanelEnding.Saved, ending)
        assertArrayEquals(png, document.bytes)
        assertEquals(listOf("replace"), document.changes)
    }

    @Test
    fun aFileTheReaderPickedIsUntouchedOnceThePreviewMayNotLeave() {
        val document = MemoryDocument(older)

        val endings = listOf(savePanel(document, png) { false }, savePanel(document, png = null) { true })
        PickedPanel.Existing(document).discard()

        assertEquals(listOf(PanelEnding.Expired, PanelEnding.Expired), endings)
        assertEquals(emptyList<String>(), document.changes)
        assertArrayEquals(older, document.bytes)
    }

    @Test
    fun aPreviewTakenBackJustBeforeTheWriteLeavesTheFileUntouched() {
        val document = MemoryDocument(older)
        var asked = 0

        val ending = savePanel(document, png) { ++asked == 1 }

        assertEquals(PanelEnding.Expired, ending)
        assertEquals(emptyList<String>(), document.changes)
        assertArrayEquals(older, document.bytes)
    }

    @Test
    fun aFileItsProviderDidNotEmptyIsAFailedSaveAndIsKept() {
        val document = MemoryDocument(older, isEmptiedToReplace = false)

        val ending = savePanel(document, png) { true }

        assertEquals(PanelEnding.Failed, ending)
        assertEquals(listOf("replace"), document.changes)
        assertEquals(older.size, document.bytes?.size)
    }

    @Test
    fun aFileItsProviderListsAsLargerThanThePictureIsAFailedSaveThoughItReadsBack() {
        val document = MemoryDocument(older, listedSize = { older.size.toLong() })

        val ending = savePanel(document, png) { true }

        assertEquals(PanelEnding.Failed, ending)
        assertEquals(listOf("replace"), document.changes)
    }

    @Test
    fun aProviderThatGivesNoSizeIsTakenByWhatItReadsBack() {
        val document = MemoryDocument(older, listedSize = { null })

        assertEquals(PanelEnding.Saved, savePanel(document, png) { true })
    }

    @Test
    fun aReplacementTakenBackHalfwayLeavesTheFileEmptyAndNeverDeletesIt() {
        val document = MemoryDocument(older)
        var isLive = true

        val ending =
            savePanel(document, png) {
                isLive = isLive && document.written == 0
                isLive
            }

        assertEquals(PanelEnding.Expired, ending)
        assertTrue(document.written in 1 until png.size)
        assertEquals(listOf("replace", "replace"), document.changes)
        assertArrayEquals(ByteArray(0), document.bytes)
    }

    @Test
    fun aReplacementNobodyWaitsForAnyMoreLeavesTheFileToTheSaveAfterIt() {
        val document = MemoryDocument(older)

        savePanel(document, png, SavePermission(isLive = { true }, isAwaited = { document.written == 0 }))
        PickedPanel.Existing(document).undoLate()

        assertEquals(listOf("replace"), document.changes)
    }

    @Test
    fun aFileFromOutsideADocumentsProviderIsNeverReplaced() {
        val file = MemoryDocument(older).picked { false }
        val made = MemoryDocument().picked { false }

        assertEquals(PickedPanel.Unknown, file)
        assertTrue(made is PickedPanel.Made)
    }

    @Test
    fun aDocumentThePickerMadeThatWasFilledSinceIsNeitherWrittenNorDeleted() {
        val document = MemoryDocument()
        val made = document.picked { true } as PickedPanel.Usable
        document.write().use { it.write(older) }
        document.changes.clear()

        val ending = savePanel(made, png, SavePermission(isLive = { true }))
        made.discard()

        assertEquals(PanelEnding.Failed, ending)
        assertEquals(emptyList<String>(), document.changes)
        assertArrayEquals(older, document.bytes)
    }

    @Test
    fun givesBackADocumentTheReaderMadeAndDidNotUse() {
        val document = MemoryDocument()

        PickedPanel.Made(document).discard()

        assertNull(document.bytes)
    }

    @Test
    fun aSaveNobodyWaitsForAnyMoreLeavesTheDocumentAlone() {
        val document = MemoryDocument()

        val ending = savePanel(document, png, SavePermission(isLive = { true }, isAwaited = { false }))

        assertEquals(PanelEnding.Failed, ending)
        assertFalse("write" in document.changes)
        assertArrayEquals(ByteArray(0), document.bytes)
    }

    @Test
    fun aSaveThatStallsBeforeItOpensTheDocumentDoesNotOpenItLater() {
        val document = MemoryDocument()
        var asked = 0

        savePanel(document, png, SavePermission(isLive = { true }, isAwaited = { ++asked == 1 }))

        assertFalse("write" in document.changes)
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
        val picks = listOf(PickedPanel.Made(unread), PickedPanel.Existing(unread))

        val endings = picks.map { savePanel(it, png, SavePermission(isLive = { true })) }
        picks.forEach { it.discard() }

        assertEquals(PickedPanel.Unknown, unread.picked { true })
        assertEquals(List(picks.size) { PanelEnding.PlaceRefused }, endings)
        assertEquals(emptyList<String>(), unread.changes)
    }
}

private fun savePanel(
    document: PickedDocument,
    png: ByteArray?,
    permission: SavePermission,
) = savePanel(document.picked { true } as PickedPanel.Usable, png, permission)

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

    override fun replace(): OutputStream {
        changes += "replace"
        return ByteArrayOutputStream()
    }

    override fun size(): Long? = null

    override fun read(): InputStream = throw IOException("offline")

    override fun delete() {
        changes += "delete"
    }
}
