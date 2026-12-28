package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Duration

private val RESTORING = WorkProgress(NoticedWork.RESTORING, bar = null)

private class FakeFrontService : FrontService {
    val calls = mutableListOf<String>()
    var isAllowed = true

    override fun comeInFront(progress: WorkProgress): Boolean {
        calls += "in front with ${progress.work}"
        return isAllowed
    }

    override fun stayAwake(limit: Duration) {
        calls += "awake for $limit"
    }

    override fun rest() {
        calls += "rest"
    }

    override fun withdrawProgress() {
        calls += "withdraw"
    }

    override fun stop() {
        calls += "stop"
    }
}

class WorkInFrontTest {
    private val delays = HandDelays()
    private val asked = FakeKeepingService()
    private val keeper = BackupWorkKeeper(delays, asked, FakeResultNotices()) { false }
    private val service = FakeFrontService()
    private val inFront = WorkInFront(keeper, service)

    private fun workGoesOn() {
        keeper.tell(BackupWorkTold(RESTORING, emptySet()))
        delays.pass(WORTH_KEEPING_AFTER.toMillis())
    }

    @Test
    fun `comes in front with the work and keeps the phone awake for an hour at most`() {
        workGoesOn()

        inFront.started()

        assertEquals(listOf("in front with RESTORING", "awake for PT1H"), service.calls)
    }

    @Test
    fun `lets the phone rest and takes its notification with it as it ends`() {
        workGoesOn()
        inFront.started()
        service.calls.clear()

        inFront.ended()

        assertEquals(listOf("rest", "withdraw"), service.calls)
    }

    @Test
    fun `keeps the phone awake once however often it is started`() {
        workGoesOn()
        inFront.started()
        inFront.started()

        assertEquals(1, service.calls.count { it.startsWith("awake") })
    }

    @Test
    fun `stops at once when the work ended before Android started it`() {
        workGoesOn()
        keeper.tell(BackupWorkTold(null, emptySet()))

        inFront.started()

        assertEquals(listOf("stop"), service.calls)
    }

    @Test
    fun `is let go, with the phone left to sleep, when Android will not have it in front`() {
        service.isAllowed = false
        workGoesOn()

        inFront.started()
        keeper.tell(BackupWorkTold(WorkProgress(NoticedWork.RESTORING, bar = 100), emptySet()))
        inFront.ended()

        assertEquals(listOf("in front with RESTORING", "withdraw"), service.calls)
        assertEquals(listOf("start", "stop"), asked.calls)
    }

    @Test
    fun `stops when Android says its time is up, and shows nothing more of the work`() {
        workGoesOn()
        inFront.started()
        service.calls.clear()

        inFront.timedOut()
        keeper.tell(BackupWorkTold(WorkProgress(NoticedWork.RESTORING, bar = 100), emptySet()))

        assertEquals(listOf("stop"), service.calls)
        assertEquals(listOf("start", "stop"), asked.calls)
    }
}
