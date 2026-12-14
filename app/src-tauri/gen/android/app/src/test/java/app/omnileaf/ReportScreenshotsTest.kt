package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportScreenshotsTest {
    private val first = ReportFrame("first", "report")
    private val retake = ReportFrame("retake", "report")
    private val png = byteArrayOf(1, 2, 3)

    @Test
    fun `the report and capture must match to read the image`() {
        val screenshots = ReportScreenshots()
        screenshots.begin(first)
        assertTrue(screenshots.keep(first, png))
        assertArrayEquals(png, screenshots.read(first))
        assertNull(screenshots.read(first.copy(report = "another report")))
        assertNull(screenshots.read(retake))
    }

    @Test
    fun `a retake clears the image and rejects late results from a cancelled capture`() {
        val screenshots = ReportScreenshots()
        screenshots.begin(first)
        assertTrue(screenshots.keep(first, png))
        screenshots.begin(retake)
        assertNull(screenshots.read(first))
        assertFalse(screenshots.keep(first, png))
        screenshots.discard(first.id)
        assertTrue(screenshots.keep(retake, png))
        screenshots.discard(retake.id)
        assertNull(screenshots.read(retake))
    }

    @Test
    fun `clearing the store also cancels a capture in flight`() {
        val screenshots = ReportScreenshots()
        screenshots.begin(first)
        screenshots.clear()
        assertFalse(screenshots.keep(first, png))
        assertNull(screenshots.read(first))
    }
}
