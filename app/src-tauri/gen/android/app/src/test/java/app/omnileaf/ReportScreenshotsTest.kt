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
    fun `a retake keeps the earlier image until it is discarded and rejects late results`() {
        val screenshots = ReportScreenshots()
        screenshots.begin(first)
        assertTrue(screenshots.keep(first, png))
        screenshots.begin(retake)
        assertArrayEquals(png, screenshots.read(first))
        assertFalse(screenshots.keep(first, png))
        assertTrue(screenshots.keep(retake, png))
        assertArrayEquals(png, screenshots.read(first))
        screenshots.discard(first.id)
        assertNull(screenshots.read(first))
        assertArrayEquals(png, screenshots.read(retake))
    }

    @Test
    fun `holds at most the picture in use and the one being checked`() {
        val screenshots = ReportScreenshots()
        val third = ReportFrame("third", "report")
        for (frame in listOf(first, retake, third)) {
            screenshots.begin(frame)
            assertTrue(screenshots.keep(frame, png))
        }
        assertNull(screenshots.read(first))
        assertArrayEquals(png, screenshots.read(retake))
        assertArrayEquals(png, screenshots.read(third))
    }

    @Test
    fun `stopping cancels a capture in flight and keeps the pictures`() {
        val screenshots = ReportScreenshots()
        screenshots.begin(first)
        assertTrue(screenshots.keep(first, png))
        screenshots.begin(retake)
        screenshots.cancelPending()
        assertFalse(screenshots.keep(retake, png))
        assertArrayEquals(png, screenshots.read(first))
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
