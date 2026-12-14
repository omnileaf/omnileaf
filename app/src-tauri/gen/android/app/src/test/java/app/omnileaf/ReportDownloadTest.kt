package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.zip.ZipInputStream

class ReportDownloadTest {
    @Test
    fun `hands the text to the writer and returns the name the store kept`() {
        val written = mutableListOf<Triple<String, String, String>>()
        val writer =
            DownloadWriter { name, mime, text ->
                written += Triple(name, mime, text.decodeToString())
                "omnileaf-report-2026-10-16 (1).txt"
            }

        val kept = saveToDownloads(writer, "omnileaf-report-2026-10-16.txt", "the report")

        assertEquals("omnileaf-report-2026-10-16 (1).txt", kept)
        assertEquals(listOf(Triple("omnileaf-report-2026-10-16.txt", "text/plain", "the report")), written)
    }

    @Test
    fun `saves the accepted image with the report in a zip`() {
        val screenshot = byteArrayOf(7, 19, 26)
        val name = "omnileaf-report-2026-10-16"
        val writer =
            DownloadWriter { filename, mime, bytes ->
                assertEquals("$name.zip", filename)
                assertEquals("application/zip", mime)
                ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
                    assertEquals("$name.txt", zip.nextEntry.name)
                    assertEquals("the report", zip.readBytes().decodeToString())
                    assertEquals("screenshot.png", zip.nextEntry.name)
                    assertArrayEquals(screenshot, zip.readBytes())
                    assertEquals(null, zip.nextEntry)
                }
                "$name (1).zip"
            }

        assertEquals("$name (1).zip", saveToDownloads(writer, "$name.txt", "the report", screenshot))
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
