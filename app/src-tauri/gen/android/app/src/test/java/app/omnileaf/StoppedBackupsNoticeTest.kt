package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.ZonedDateTime

private class FakeStoppedNotices : StoppedNotices {
    val calls = mutableListOf<String>()
    var isAllowed = true

    override fun canShow(): Boolean = isAllowed

    override fun postStopped() {
        calls += "post"
    }

    override fun withdrawStopped() {
        calls += "withdraw"
    }
}

class StoppedBackupsNoticeTest {
    private val store = MemoryUpdateStore()
    private val notices = FakeStoppedNotices()
    private var isInFront = false
    private val firstFailure = ZonedDateTime.parse("2026-12-21T23:30:00+11:00[Australia/Sydney]")

    private fun settle(now: ZonedDateTime?) =
        StoppedBackupsNotice(store, notices) { isInFront }
            .settle(firstFailure.toInstant().takeIf { now != null }, now ?: firstFailure)

    @Test
    fun `says nothing before backups have failed for three days`() {
        settle(firstFailure)
        settle(ZonedDateTime.parse("2026-12-23T23:59:00+11:00[Australia/Sydney]"))

        assertEquals(emptyList<String>(), notices.calls)
    }

    @Test
    fun `counts days as a calendar does, however few hours of the first are left`() {
        settle(ZonedDateTime.parse("2026-12-24T00:10:00+11:00[Australia/Sydney]"))

        assertEquals(listOf("post"), notices.calls)
    }

    @Test
    fun `says it once from the third day on, however often backups fail after that`() {
        settle(ZonedDateTime.parse("2026-12-24T00:10:00+11:00[Australia/Sydney]"))
        settle(firstFailure.plusDays(4))
        settle(firstFailure.plusDays(9))

        assertEquals(listOf("post"), notices.calls)
    }

    @Test
    fun `takes it back at the next success, and says it again only for new failures`() {
        settle(firstFailure.plusDays(3))
        settle(null)
        settle(null)
        settle(firstFailure.plusDays(3))

        assertEquals(listOf("post", "withdraw", "post"), notices.calls)
    }

    @Test
    fun `waits for the reader to leave the app, whose settings say it already`() {
        isInFront = true
        settle(firstFailure.plusDays(3))
        assertEquals(emptyList<String>(), notices.calls)
        isInFront = false

        settle(firstFailure.plusDays(4))

        assertEquals(listOf("post"), notices.calls)
    }

    @Test
    fun `is still owed once notifications are allowed`() {
        notices.isAllowed = false
        settle(firstFailure.plusDays(3))
        assertEquals(emptyList<String>(), notices.calls)
        notices.isAllowed = true

        settle(firstFailure.plusDays(4))

        assertEquals(listOf("post"), notices.calls)
    }
}
