package app.omnileaf

import java.io.File

private const val NOTE_FILE = "automatic-backup-crash.json"
private val FIRST_AT = Regex(""""firstAtMs":(\d+)""")

/** Notes a backup that failed before the engine could record it, such as when its native library fails to load, for the engine to read. */
internal class BackupCrashNote(
    dataFolder: File,
) {
    private val note = File(dataFolder, NOTE_FILE)

    /** Keeps the first such failure's time, so a run that never gets as far as the engine still turns late. */
    fun failedAt(atMs: Long) {
        val first =
            FIRST_AT
                .find(if (note.exists()) note.readText() else "")
                ?.groupValues
                ?.get(1)
                ?.toLongOrNull() ?: atMs
        val unsaved = File(note.path + ".partial")
        unsaved.writeText("""{"atMs":$atMs,"firstAtMs":$first}""")
        unsaved.renameTo(note)
    }
}
