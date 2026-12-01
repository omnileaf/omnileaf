package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private val VERSION = ReleaseVersion(0, 2, 0)
private const val HEADLINE = "Series pages show Volumes, Chapters and Specials as tabs"

class UpdateNoticeBodyTest {
    @Test
    fun `keeps the whole headline for the notice's body`() {
        val body = UpdateNoticeBody.of(PublishedRelease(VERSION, HEADLINE))

        assertEquals(UpdateNoticeBody.Wrapped(HEADLINE), body)
    }

    @Test
    fun `leaves the body out of a release with no notes`() {
        val body = UpdateNoticeBody.of(PublishedRelease(VERSION, headline = null))

        assertEquals(UpdateNoticeBody.None, body)
    }
}

private const val LONG_HEADLINE =
    "Series pages show Volumes, Chapters and Specials as tabs, and the reader keeps your place across every book in a series"

private class RecordedLines : NoticeLines {
    val written = mutableListOf<String>()

    override fun collapsed(text: String) {
        written += "collapsed: $text"
    }

    override fun expanded(text: String) {
        written += "expanded: $text"
    }
}

class UpdateNoticeLinesTest {
    @Test
    fun `gives a short headline the collapsed line and the big-text style's expanded text`() {
        val lines = RecordedLines()

        UpdateNoticeBody.Wrapped(HEADLINE).writeTo(lines)

        assertEquals(listOf("collapsed: $HEADLINE", "expanded: $HEADLINE"), lines.written)
    }

    @Test
    fun `puts the whole of a long headline in the big-text style, shown in full when the notice is expanded`() {
        val lines = RecordedLines()

        UpdateNoticeBody.Wrapped(LONG_HEADLINE).writeTo(lines)

        assertEquals(listOf("collapsed: $LONG_HEADLINE", "expanded: $LONG_HEADLINE"), lines.written)
    }

    @Test
    fun `writes no lines for a release with no notes`() {
        val lines = RecordedLines()

        UpdateNoticeBody.None.writeTo(lines)

        assertEquals(emptyList<String>(), lines.written)
    }
}
