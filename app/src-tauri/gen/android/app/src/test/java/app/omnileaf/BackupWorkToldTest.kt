package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BackupWorkToldTest {
    @Test
    fun `reads each kind of work by its number`() {
        val told = (0..4).map { BackupWorkTold.of(it, NO_BAR, intArrayOf()).running?.work }

        assertEquals(
            listOf(
                NoticedWork.GETTING_FILE,
                NoticedWork.RESTORING,
                NoticedWork.UNDOING,
                NoticedWork.BACKING_UP,
                NoticedWork.SAVING_COPY,
            ),
            told,
        )
    }

    @Test
    fun `reads how far the bar is filled, and no length for work with no end known`() {
        assertEquals(WorkProgress(NoticedWork.GETTING_FILE, bar = 250), BackupWorkTold.of(0, 250, intArrayOf()).running)
        assertEquals(WorkProgress(NoticedWork.GETTING_FILE, bar = null), BackupWorkTold.of(0, NO_BAR, intArrayOf()).running)
        assertEquals(WorkProgress(NoticedWork.GETTING_FILE, bar = null), BackupWorkTold.of(0, FULL_BAR + 1, intArrayOf()).running)
    }

    @Test
    fun `reads every result with whether it failed`() {
        val told = BackupWorkTold.of(NOTHING_RUNS, NO_BAR, intArrayOf(2, 7))

        assertEquals(
            BackupWorkTold(null, setOf(WorkResult(NoticedWork.RESTORING, false), WorkResult(NoticedWork.BACKING_UP, true))),
            told,
        )
    }

    @Test
    fun `leaves out numbers it does not know`() {
        assertEquals(BackupWorkTold.NOTHING, BackupWorkTold.of(5, NO_BAR, intArrayOf(-1, 10)))
    }

    @Test
    fun `has no place for a title, a name or a count`() {
        val holding = listOf(WorkProgress::class.java, WorkResult::class.java).flatMap { it.declaredFields.toList() }

        assertEquals(setOf("work", "bar", "hasFailed"), holding.map { it.name }.toSet())
        assertTrue(holding.none { it.type == String::class.java || it.type == Any::class.java })
    }

    private companion object {
        const val NOTHING_RUNS = -1
        const val NO_BAR = -1
    }
}
