package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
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
    fun `rolls back a denied write and preserves the primary failure`() {
        val denied = SecurityException("write denied")
        val cleanup = IOException("cleanup failed")
        val thrown =
            assertThrows(SecurityException::class.java) {
                finishDownload(
                    write = { throw denied },
                    nameInDownloads = { error("no read after failed write") },
                    publish = { error("no publish after failed write") },
                    rollback = { throw cleanup },
                )
            }

        assertSame(denied, thrown)
        assertEquals(listOf(cleanup), thrown.suppressed.toList())
    }

    @Test
    fun `removes an unreadable pending name before publishing the file`() {
        val actions = mutableListOf<String>()
        assertThrows(IOException::class.java) {
            finishDownload(
                write = { actions += "write" },
                nameInDownloads = { null },
                publish = { actions += "publish" },
                rollback = { actions += "remove" },
            )
        }
        assertEquals(listOf("write", "remove"), actions)
    }

    @Test
    fun `removes the file when the provider fails to read its final name`() {
        var published = false
        var removed = false
        assertThrows(IOException::class.java) {
            finishDownload(
                write = {},
                nameInDownloads = { if (published) null else "pending.zip" },
                publish = { published = true },
                rollback = { removed = true },
            )
        }
        assertEquals(true, removed)
    }

    @Test
    fun `reports the final name if publishing changed it`() {
        var published = false
        val name =
            finishDownload(
                write = {},
                nameInDownloads = { if (published) "report (1).zip" else "report.zip" },
                publish = { published = true },
                rollback = { error("successful download must be kept") },
            )
        assertEquals("report (1).zip", name)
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
