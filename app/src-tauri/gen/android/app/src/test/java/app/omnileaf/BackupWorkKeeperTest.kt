package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private val RESTORING = WorkProgress(NoticedWork.RESTORING, bar = null)
private val RESTORED = WorkResult(NoticedWork.RESTORING, hasFailed = false)
private val NOT_RESTORED = WorkResult(NoticedWork.RESTORING, hasFailed = true)
private val BACKED_UP = WorkResult(NoticedWork.BACKING_UP, hasFailed = false)

internal class FakeKeepingService : KeepingService {
    val calls = mutableListOf<String>()
    var isAllowed = true

    override fun start(): Boolean {
        calls += "start"
        return isAllowed
    }

    override fun show(progress: WorkProgress) {
        calls += "show ${progress.bar}"
    }

    override fun stop() {
        calls += "stop"
    }
}

internal class FakeResultNotices : ResultNotices {
    val calls = mutableListOf<String>()
    val shown = mutableSetOf<WorkResult>()

    override fun post(result: WorkResult) {
        calls += "post"
        shown += result
    }

    override fun withdraw(result: WorkResult) {
        calls += "withdraw"
        shown -= result
    }
}

class BackupWorkKeeperTest {
    private val delays = HandDelays()
    private val service = FakeKeepingService()
    private val notices = FakeResultNotices()
    private var isInFront = false
    private val keeper = BackupWorkKeeper(delays, service, notices) { isInFront }

    private fun tell(
        running: WorkProgress? = null,
        vararg results: WorkResult,
    ) = keeper.tell(BackupWorkTold(running, results.toSet()))

    private fun getting(bar: Int?) = WorkProgress(NoticedWork.GETTING_FILE, bar)

    private fun keep(progress: WorkProgress = RESTORING) {
        tell(progress)
        delays.pass(STARTS_AFTER_MS)
        service.calls.clear()
    }

    @Test
    fun `asks for no service for work that ends within two seconds`() {
        tell(RESTORING)
        delays.pass(STARTS_AFTER_MS - 1)
        tell()
        delays.pass(HOUR_MS)

        assertEquals(emptyList<String>(), service.calls)
    }

    @Test
    fun `starts the service once work has run two seconds and stops it as the work ends`() {
        tell(RESTORING)
        delays.pass(STARTS_AFTER_MS)
        tell()

        assertEquals(listOf("start", "stop"), service.calls)
    }

    @Test
    fun `counts the two seconds from the start of the work, not from its last stage`() {
        tell(getting(bar = null))
        delays.pass(STARTS_AFTER_MS - 1)
        tell(getting(bar = 100))
        delays.pass(1)

        assertEquals(listOf("start"), service.calls)
        assertEquals(getting(bar = 100), keeper.progress)
    }

    @Test
    fun `keeps one service through work that takes over from other work`() {
        keep(getting(bar = 100))

        tell(RESTORING)
        tell()

        assertEquals(listOf("show null", "stop"), service.calls)
        assertNull(keeper.progress)
    }

    @Test
    fun `shows a change at once and then at most one a second, the newest first`() {
        keep(getting(bar = 100))

        tell(getting(bar = 200))
        tell(getting(bar = 300))
        delays.pass(SECOND_MS - 1)
        tell(getting(bar = 400))
        delays.pass(1)
        tell(getting(bar = 500))
        delays.pass(SECOND_MS)

        assertEquals(listOf("show 200", "show 400", "show 500"), service.calls)
    }

    @Test
    fun `shows nothing again while nothing changes`() {
        keep()

        repeat(3) {
            tell(RESTORING)
            delays.pass(SECOND_MS)
        }

        assertEquals(emptyList<String>(), service.calls)
    }

    @Test
    fun `shows nothing more once the work has ended`() {
        keep(getting(bar = 100))

        tell(getting(bar = 200))
        tell(getting(bar = 300))
        tell()
        delays.pass(HOUR_MS)

        assertEquals(listOf("show 200", "stop"), service.calls)
    }

    @Test
    fun `shows the next work's change at once, though the last work ended just after a change`() {
        keep(getting(bar = 100))
        tell(getting(bar = 200))
        tell()
        keep(getting(bar = 100))

        tell(getting(bar = 300))

        assertEquals(listOf("show 300"), service.calls)
    }

    @Test
    fun `leaves the work alone after a refused start and asks again only for the next work`() {
        service.isAllowed = false
        tell(RESTORING)
        delays.pass(STARTS_AFTER_MS)
        tell(getting(bar = 100))
        delays.pass(HOUR_MS)
        tell()

        assertEquals(listOf("start"), service.calls)

        tell(RESTORING)
        delays.pass(STARTS_AFTER_MS)

        assertEquals(listOf("start", "start"), service.calls)
    }

    @Test
    fun `shows nothing more once Android refused to bring the started service in front`() {
        keep()

        keeper.refused()
        tell(getting(bar = 100))
        delays.pass(HOUR_MS)
        tell()

        assertEquals(listOf("stop"), service.calls)
    }

    @Test
    fun `lets go after an hour however long the work goes on, and not for the next work too`() {
        keep()

        delays.pass(HOUR_MS)
        tell(getting(bar = 100))
        delays.pass(HOUR_MS)

        assertEquals(listOf("stop"), service.calls)
        tell()
        tell(RESTORING)
        delays.pass(STARTS_AFTER_MS)
        assertEquals(listOf("stop", "start"), service.calls)
    }

    @Test
    fun `an hour counts for each service on its own`() {
        keep()
        delays.pass(HOUR_MS - 1)
        tell()
        keep()

        delays.pass(STARTS_AFTER_MS)

        assertEquals(emptyList<String>(), service.calls)
    }

    @Test
    fun `lets go when Android says the time is up, and posts no result`() {
        keep()

        keeper.timedOut()

        assertEquals(listOf("stop"), service.calls)
        assertEquals(emptyList<String>(), notices.calls)
    }

    @Test
    fun `shows the work again once notifications are allowed, and only while it is kept going`() {
        tell(RESTORING)
        keeper.mayShow()
        assertEquals(emptyList<String>(), service.calls)
        delays.pass(STARTS_AFTER_MS)

        keeper.mayShow()
        tell()
        keeper.mayShow()

        assertEquals(listOf("start", "show null", "stop"), service.calls)
    }

    @Test
    fun `tells how work ended while the app is away, short work too`() {
        tell(RESTORING)
        tell(null, RESTORED)

        assertEquals(setOf(RESTORED), notices.shown)
    }

    @Test
    fun `posts nothing while the app is in front, nor once it is left`() {
        isInFront = true
        tell(null, RESTORED)
        isInFront = false
        tell(RESTORING, RESTORED)

        assertEquals(emptyList<String>(), notices.calls)
    }

    @Test
    fun `posts a result once`() {
        tell(null, NOT_RESTORED)
        tell(RESTORING, NOT_RESTORED)

        assertEquals(listOf("post"), notices.calls)
    }

    @Test
    fun `withdraws a result once the app has told it, and no other`() {
        tell(null, RESTORED, BACKED_UP)
        isInFront = true

        tell(null, BACKED_UP)

        assertEquals(setOf(BACKED_UP), notices.shown)
    }

    @Test
    fun `withdraws what an earlier process posted once this one has told it`() {
        notices.shown += RESTORED
        isInFront = true
        tell(null, RESTORED)

        tell()

        assertEquals(emptySet<WorkResult>(), notices.shown)
    }

    private companion object {
        const val SECOND_MS = 1_000L
        const val STARTS_AFTER_MS = 2_000L
        const val HOUR_MS = 3_600_000L
    }
}
