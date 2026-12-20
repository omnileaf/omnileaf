package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class BackupCrashNoteTest {
    @get:Rule
    val folder = TemporaryFolder()

    @Test
    fun `notes the latest failure and keeps the first`() {
        val note = BackupCrashNote(folder.root)

        note.failedAt(1_000)
        note.failedAt(2_000)

        assertEquals("""{"atMs":2000,"firstAtMs":1000}""", File(folder.root, "automatic-backup-crash.json").readText())
    }
}
