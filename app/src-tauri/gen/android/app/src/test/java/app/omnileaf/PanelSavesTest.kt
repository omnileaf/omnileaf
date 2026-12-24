package app.omnileaf

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private val SHORT: Duration = Duration.ofMillis(50)
private val LONG: Duration = Duration.ofSeconds(10)

class PanelSavesTest {
    private val png = ByteArray(3 * DEFAULT_BUFFER_SIZE) { it.toByte() }
    private val older = ByteArray(png.size + 1) { 1 }
    private val executor = Executors.newCachedThreadPool()
    private val saves = PanelSaves(TimedSteps(executor))
    private val release = CountDownLatch(1)

    @After
    fun stop() {
        release.countDown()
        executor.shutdownNow()
    }

    private fun stall() {
        release.await()
    }

    private fun resume() {
        release.countDown()
        executor.shutdown()
        assertTrue(executor.awaitTermination(LONG.seconds, TimeUnit.SECONDS))
    }

    private fun save(
        panel: PickedPanel.Usable,
        limit: Duration = LONG,
    ) = saves.save(panel, png, limit) { true }

    /** The same document picked again, which is a new object each time. */
    private fun pickedAgain(document: MemoryDocument): PickedPanel.Usable {
        val again = object : PickedDocument by document {}
        return again.picked { true } as PickedPanel.Usable
    }

    @Test
    fun aRetryIsRefusedWhileAStalledSaveMayStillDeleteItsDocument() {
        val document = MemoryDocument()
        document.beforeWrite = { if (document.written > 0) stall() }

        val stalled = save(PickedPanel.Made(document), SHORT)
        val changesBefore = document.changes.toList()
        val retried = save(pickedAgain(document))
        val changesAfter = document.changes.toList()
        resume()

        assertEquals(listOf(PanelEnding.Failed, PanelEnding.Failed), listOf(stalled, retried))
        assertEquals(changesBefore, changesAfter)
    }

    @Test
    fun aRetryIsRefusedWhileALateOpenMayStillEmptyItsFile() {
        val document = MemoryDocument(older)
        document.whileEmptying = ::stall

        val stalled = save(PickedPanel.Existing(document), SHORT)
        val retried = save(pickedAgain(document))
        val changesWhileHeld = document.changes.toList()
        resume()

        assertEquals(listOf(PanelEnding.OldFileGone, PanelEnding.Failed), listOf(stalled, retried))
        assertEquals(listOf("replace"), changesWhileHeld)
    }

    @Test
    fun aRetryIsTakenOnceTheStalledSaveHasEnded() {
        val document = MemoryDocument(older)
        document.beforeWrite = ::stall

        val stalled = save(PickedPanel.Existing(document), SHORT)
        release.countDown()
        val retried =
            generateSequence { save(PickedPanel.Existing(document)) }
                .onEach { if (it != PanelEnding.Saved) Thread.sleep(SHORT.toMillis()) }
                .take(100)
                .first { it == PanelEnding.Saved }

        assertEquals(listOf(PanelEnding.OldFileGone, PanelEnding.Saved), listOf(stalled, retried))
        assertArrayEquals(png, document.bytes)
    }

    @Test
    fun aDocumentTakenBackIsLeftAloneWhileASaveMayStillTouchIt() {
        val document = MemoryDocument()
        document.beforeWrite = ::stall

        save(PickedPanel.Made(document), SHORT)
        saves.discard(PickedPanel.Made(document), LONG)
        val changesWhileHeld = document.changes.toList()
        resume()

        assertEquals(listOf("write"), changesWhileHeld)
    }

    @Test
    fun aSaveIsRefusedWhileAStalledTakingBackMayStillDeleteItsDocument() {
        val document = MemoryDocument()
        document.beforeDelete = ::stall

        saves.discard(PickedPanel.Made(document), SHORT)
        val ending = save(PickedPanel.Made(document))
        resume()

        assertEquals(PanelEnding.Failed, ending)
    }

    @Test
    fun aSaveThatStallsBeforeTheFileIsEmptiedFailsAndNeverEmptiesItLater() {
        val document = MemoryDocument(older)
        document.beforeEmptying = ::stall

        val ending = save(PickedPanel.Existing(document), SHORT)
        resume()

        assertEquals(PanelEnding.Failed, ending)
        assertArrayEquals(older, document.bytes)
    }

    @Test
    fun aSaveThatStallsAfterTheFileWasEmptiedSaysTheOldOneIsGone() {
        val document = MemoryDocument(older)
        document.beforeWrite = { if (document.written > 0) stall() }

        val ending = save(PickedPanel.Existing(document), SHORT)
        resume()

        assertEquals(PanelEnding.OldFileGone, ending)
    }

    @Test
    fun aReplacementThatWasWholeWhenTheWaitEndedIsKept() {
        val document = MemoryDocument(older)
        document.beforeRead = { if (document.written > 0) stall() }

        val ending = save(PickedPanel.Existing(document), SHORT)
        resume()

        assertEquals(PanelEnding.OldFileGone, ending)
        assertEquals(listOf("replace"), document.changes)
        assertArrayEquals(png, document.bytes)
    }

    @Test
    fun aNewDocumentThatStallsWhileItIsReadBackIsDeletedOnceItEnds() {
        val document = MemoryDocument()
        document.beforeRead = { if (document.written > 0) stall() }

        val ending = save(PickedPanel.Made(document), SHORT)
        resume()

        assertEquals(PanelEnding.Failed, ending)
        assertEquals(listOf("write", "delete"), document.changes)
    }
}
