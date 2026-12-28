package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BackupNoticeWordsTest {
    private val store = MemoryUpdateStore()
    private val words = BackupNoticeWords(store) { "built-in ${it.id}" }
    private val handed = BackupNoticeWord.entries.associate { it.id to "handed ${it.id}" }

    @Test
    fun `says the built-in words until the app hands over its own`() {
        assertEquals("built-in restoring", words.of(BackupNoticeWord.RESTORING))
    }

    @Test
    fun `says the words the app handed over, after a new start too`() {
        assertTrue(words.remember(handed))

        val later = BackupNoticeWords(store) { "built-in" }
        assertEquals(BackupNoticeWord.entries.map { "handed ${it.id}" }, BackupNoticeWord.entries.map(later::of))
    }

    @Test
    fun `keeps all of the words or none`() {
        assertFalse(words.remember(handed - "stopped"))
        assertFalse(words.remember(handed + ("restored" to " ")))

        assertEquals(emptyMap<String, String>(), store.snapshot())
    }

    @Test
    fun `says only built-in words while one of the remembered is missing after an update`() {
        words.remember(handed)
        store.write(mapOf("words.stopped" to null))

        assertEquals("built-in restoring", words.of(BackupNoticeWord.RESTORING))
    }

    @Test
    fun `names each kind of work and each way it ends in words of its own`() {
        val progress = NoticedWork.entries.map { WorkProgress(it, bar = null).title }
        val results = NoticedWork.entries.flatMap { work -> listOf(false, true).map { WorkResult(work, hasFailed = it).title } }

        assertEquals(listOf("gettingFile", "restoring", "undoing", "backingUp", "savingCopy"), progress.map { it.id })
        assertEquals(
            listOf(
                "fileReady",
                "fileUnreadable",
                "restored",
                "notRestored",
                "undone",
                "notUndone",
                "backedUp",
                "notBackedUp",
                "copySaved",
                "copyNotSaved",
            ),
            results.map { it.id },
        )
    }
}
