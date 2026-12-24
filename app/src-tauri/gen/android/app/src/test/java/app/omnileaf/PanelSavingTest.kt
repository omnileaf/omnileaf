package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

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
    fun aFileItsProviderDidNotEmptyHoldsNeitherPictureAndSaysSo() {
        val document = MemoryDocument(older, isEmptiedToReplace = false)

        val ending = savePanel(document, png) { true }

        assertEquals(PanelEnding.OldFileGone, ending)
        assertEquals(listOf("replace"), document.changes)
        assertEquals(older.size, document.bytes?.size)
    }

    @Test
    fun aFileItsProviderStillListsWithItsOldSizeIsSavedOnceItReadsBack() {
        val document = MemoryDocument(older, listedSize = { older.size.toLong() })

        val ending = savePanel(document, png) { true }

        assertEquals(PanelEnding.Saved, ending)
        assertArrayEquals(png, document.bytes)
    }

    @Test
    fun aPreviewTakenBackAsTheFileOpensLeavesItWhole() {
        val document = MemoryDocument(older)
        var isLive = true
        document.beforeEmptying = { isLive = false }

        val ending = savePanel(document, png) { isLive }

        assertEquals(PanelEnding.Expired, ending)
        assertEquals(emptyList<String>(), document.changes)
        assertArrayEquals(older, document.bytes)
    }

    @Test
    fun aReplacementIsFinishedOnceTheFileIsEmptiedThoughThePreviewIsTakenBack() {
        for (takenBackAt in listOf(0, DEFAULT_BUFFER_SIZE, png.size)) {
            val document = MemoryDocument(older)

            val ending = savePanel(document, png) { document.changes.isEmpty() || document.written < takenBackAt }

            assertEquals(PanelEnding.Saved, ending)
            assertEquals(listOf("replace"), document.changes)
            assertArrayEquals(png, document.bytes)
        }
    }

    @Test
    fun aReplacementThatFailsAfterTheFileWasEmptiedSaysTheOldOneIsGone() {
        val full = MemoryDocument(older).apply { beforeWrite = { if (written > 0) throw IOException("no space left") } }
        val gone = MemoryDocument(older).apply { beforeRead = { if (written > 0) throw IOException("the provider is gone") } }

        val endings = listOf(full, gone).map { savePanel(it, png) { true } }

        assertEquals(listOf(PanelEnding.OldFileGone, PanelEnding.OldFileGone), endings)
        assertEquals(listOf(listOf("replace"), listOf("replace")), listOf(full.changes, gone.changes))
    }

    @Test
    fun aFileThatCouldNotBeOpenedIsOnlyAFailedSave() {
        val document = MemoryDocument(older).apply { beforeEmptying = { throw IOException("locked") } }

        assertEquals(PanelEnding.Failed, savePanel(document, png) { true })
        assertArrayEquals(older, document.bytes)
    }

    @Test
    fun aFileItsProviderCouldNotEmptyIsOnlyAFailedSaveWhileItHoldsWhatItHeld() {
        val document = MemoryDocument(older)
        val refusing =
            object : PickedDocument by document {
                override fun replace(mayEmpty: () -> Boolean): OutputStream? = if (mayEmpty()) throw IOException("read only") else null
            }

        assertEquals(PanelEnding.Failed, savePanel(refusing, png) { true })
    }

    @Test
    fun aFileItsProviderEmptiedByOpeningItIsGoneThoughThePreviewWasTakenBack() {
        val document = MemoryDocument(older)
        var isLive = true
        document.beforeEmptying = {
            document.lose()
            isLive = false
        }

        assertEquals(PanelEnding.OldFileGone, savePanel(document, png) { isLive })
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
    override val id = "unread"
    val changes = mutableListOf<String>()

    override fun content() = DocumentContent.UNKNOWN

    override fun write(): OutputStream {
        changes += "write"
        return ByteArrayOutputStream()
    }

    override fun replace(mayEmpty: () -> Boolean): OutputStream {
        changes += "replace"
        return ByteArrayOutputStream()
    }

    override fun isEmptyFile() = false

    override fun size(): Long? = null

    override fun read(): InputStream = throw IOException("offline")

    override fun delete() {
        changes += "delete"
    }
}
