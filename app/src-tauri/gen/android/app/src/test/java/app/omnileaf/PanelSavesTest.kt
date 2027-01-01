package app.omnileaf

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.time.Duration
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Future
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

private val SHORT: Duration = Duration.ofMillis(50)
private val LONG: Duration = Duration.ofSeconds(10)

/** Starts no wait before the first step has reached its stall, however late a loaded machine runs it. */
private class StallingExecutor(
    private val reached: CountDownLatch,
) : ThreadPoolExecutor(0, Int.MAX_VALUE, LONG.seconds, TimeUnit.SECONDS, SynchronousQueue()) {
    override fun <T> submit(task: Callable<T>): Future<T> =
        super.submit(task).also { assertTrue("no step stalled", reached.await(LONG.seconds, TimeUnit.SECONDS)) }
}

class PanelSavesTest {
    private val png = ByteArray(3 * DEFAULT_BUFFER_SIZE) { it.toByte() }
    private val older = ByteArray(png.size + 1) { 1 }
    private val reached = CountDownLatch(1)
    private val release = CountDownLatch(1)
    private val executor = StallingExecutor(reached)
    private val saves = PanelSaves(TimedSteps(executor))

    @After
    fun stop() {
        release.countDown()
        executor.shutdownNow()
    }

    private fun stall() {
        reached.countDown()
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
    ) = saves.save(panel, PanelBytes(png), limit) { true }

    /** The same document picked again, which is a new object each time. */
    private fun pickedAgain(
        document: MemoryDocument,
        id: String = document.id,
    ): PickedPanel.Usable {
        val again =
            object : PickedDocument by document {
                override val id = id
            }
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
    fun aNewDocumentThatWasWholeWhenTheWaitEndedIsKept() {
        val document = MemoryDocument()
        document.beforeRead = { if (document.written == png.size) stall() }

        val ending = save(PickedPanel.Made(document), SHORT)
        resume()

        assertEquals(PanelEnding.Failed, ending)
        assertEquals(listOf("write"), document.changes)
        assertArrayEquals(png, document.bytes)
    }

    @Test
    fun aNewDocumentThatStallsHalfwayIsDeletedOnceItEnds() {
        val document = MemoryDocument()
        document.beforeWrite = { if (document.written > 0) stall() }

        val ending = save(PickedPanel.Made(document), SHORT)
        resume()

        assertEquals(PanelEnding.Failed, ending)
        assertEquals(listOf("write", "delete"), document.changes)
    }

    @Test
    fun aNewDocumentThatStallsHalfwayAndCannotBeCheckedOnceItEndsIsLeftAlone() {
        val unreadable = MemoryDocument().apply { beforeRead = { throw IOException("offline") } }
        val unmeasured = MemoryDocument(listedSize = { null })

        for (document in listOf(unreadable, unmeasured)) {
            val reached = CountDownLatch(1)
            val release = CountDownLatch(1)
            val executor = StallingExecutor(reached)
            document.beforeWrite = {
                if (document.written > 0) {
                    reached.countDown()
                    release.await()
                }
            }

            val ending = PanelSaves(TimedSteps(executor)).save(PickedPanel.Made(document), PanelBytes(png), SHORT) { true }
            release.countDown()
            executor.shutdown()

            assertTrue(executor.awaitTermination(LONG.seconds, TimeUnit.SECONDS))
            assertEquals(PanelEnding.Failed, ending)
            assertEquals(listOf("write"), document.changes)
        }
    }

    @Test
    fun aPictureIsClosedOnceItIsSavedOrRefused() {
        val pictures = List(2) { PanelBytes(png) }
        val unstalled = PanelSaves()

        unstalled.save(PickedPanel.Made(MemoryDocument()), pictures[0], LONG) { true }
        unstalled.save(PickedPanel.Made(MemoryDocument()), pictures[1], LONG) { false }

        assertEquals(listOf(1, 1), pictures.map { it.closed })
    }

    @Test
    fun aPictureStaysOpenUntilTheStalledSaveThatReadsItHasEnded() {
        val picture = PanelBytes(png)
        val document = MemoryDocument()
        document.beforeWrite = { if (document.written > 0) stall() }

        saves.save(PickedPanel.Made(document), picture, SHORT) { true }
        val closedWhileHeld = picture.closed
        resume()

        assertEquals(listOf(0, 1), listOf(closedWhileHeld, picture.closed))
    }

    /** What happened to a document filled again through another address while the save that made it was stalled, and what it holds. */
    private fun afterARetryElsewhere(retry: ByteArray): MemoryDocument {
        val document = MemoryDocument()
        document.beforeWrite = {
            if (document.written > 0) {
                document.beforeWrite = {}
                stall()
            }
        }

        val stalled = save(PickedPanel.Made(document), SHORT)
        val again = pickedAgain(document, id = "the same through another provider")
        val retried = saves.save(again, PanelBytes(retry), LONG) { true }
        resume()

        assertEquals(listOf(PanelEnding.Failed, PanelEnding.Saved), listOf(stalled, retried))
        assertEquals(listOf("write", "replace"), document.changes)
        return document
    }

    @Test
    fun aStalledSaveThatGoesOnLeavesThePictureSavedSinceThroughAnotherAddress() {
        assertArrayEquals(png, afterARetryElsewhere(png).bytes)
    }

    @Test
    fun aStalledSaveThatGoesOnDeletesNoOtherPictureSavedSinceThroughAnotherAddress() {
        assertEquals(older.size, afterARetryElsewhere(older).bytes?.size)
    }
}
