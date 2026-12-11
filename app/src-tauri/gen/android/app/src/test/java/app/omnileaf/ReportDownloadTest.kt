package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

class ReportDownloadTest {
    @Test
    fun `hands the text to the writer and returns the name the store kept`() {
        val written = mutableListOf<Triple<String, String, String>>()
        val writer =
            DownloadWriter { name, mime, text ->
                written += Triple(name, mime, text)
                "omnileaf-report-2026-10-16 (1).txt"
            }

        val kept = saveToDownloads(writer, "omnileaf-report-2026-10-16.txt", "the report")

        assertEquals("omnileaf-report-2026-10-16 (1).txt", kept)
        assertEquals(listOf(Triple("omnileaf-report-2026-10-16.txt", "text/plain", "the report")), written)
    }

    @Test
    fun `asks android for its downloads view`() {
        val started = mutableListOf<String>()

        showDownloads { action -> started.add(action) }

        assertEquals(listOf("android.intent.action.VIEW_DOWNLOADS"), started)
    }

    @Test
    fun `fails in words when no app on the phone shows downloads`() {
        val failure = assertThrows(IOException::class.java) { showDownloads { false } }

        assertEquals("no app on the phone shows Downloads", failure.message)
    }
}
