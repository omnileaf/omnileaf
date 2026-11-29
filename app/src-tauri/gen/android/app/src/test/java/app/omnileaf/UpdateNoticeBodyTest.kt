package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

private val VERSION = ReleaseVersion(0, 2, 0)
private const val HEADLINE = "Series pages show Volumes, Chapters and Specials as tabs"

class UpdateNoticeBodyTest {
    @Test
    fun `wraps the headline over as many lines as it needs`() {
        val body = UpdateNoticeBody.of(PublishedRelease(VERSION, HEADLINE))

        assertEquals(UpdateNoticeBody.Wrapped(HEADLINE), body)
    }

    @Test
    fun `leaves the body out of a release with no notes`() {
        val body = UpdateNoticeBody.of(PublishedRelease(VERSION, headline = null))

        assertEquals(UpdateNoticeBody.None, body)
    }
}
