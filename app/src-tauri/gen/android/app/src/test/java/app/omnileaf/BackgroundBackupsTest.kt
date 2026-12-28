package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.ZonedDateTime
import java.util.concurrent.Executor
import kotlin.concurrent.thread

private const val SETTLED_AFTER_MS = 100L

private class FakeBackupEngine(
    private val calls: MutableList<String>,
) : BackupEngine {
    var isBroken = false

    override fun backUpIfDue(now: ZonedDateTime): Int = called("run") { 0 }

    override fun answer(
        request: String,
        now: ZonedDateTime,
    ): String = called("answer $request") { "answered" }

    override fun periodMs(): Long = called("period") { 0 }

    override fun failingSince(now: ZonedDateTime): Instant = Instant.EPOCH

    private fun <T> called(
        name: String,
        answer: () -> T,
    ): T {
        calls += name
        if (isBroken) throw UnsatisfiedLinkError("no omnileaf_app")
        return answer()
    }
}

/** Runs each task when a test says so, as another thread would once it gets to it. */
private class LaterExecutor : Executor {
    private var waiting = emptyList<Runnable>()

    override fun execute(task: Runnable) {
        waiting = waiting + task
    }

    fun runAll() {
        val tasks = waiting
        waiting = emptyList()
        tasks.forEach(Runnable::run)
    }
}

class BackgroundBackupsTest {
    private val calls = mutableListOf<String>()
    private val lines = mutableListOf<String>()
    private val log = PrivateLog { _, line -> lines += line }
    private val engine = FakeBackupEngine(calls)

    private fun backups(settlings: Executor = Executor(Runnable::run)) =
        BackgroundBackups(
            engine,
            schedule = { periodMs -> calls += "schedule $periodMs" },
            noteFailure = { calls += "note" },
            StoppedBackups(settlings, log) { calls += "settle" },
            log,
        )

    @Test
    fun `settles whether backups have stopped after each run, before the job may end`() {
        backups().backUpInJob()

        assertEquals(listOf("run", "settle"), calls)
    }

    @Test
    fun `waits after a run until it is settled on another thread, as Android may end the app with the job`() {
        val settledLate =
            Executor { task ->
                thread {
                    Thread.sleep(SETTLED_AFTER_MS)
                    task.run()
                }
            }

        backups(settledLate).backUpInJob()

        assertEquals(listOf("run", "settle"), calls)
    }

    @Test
    fun `settles it after a request, which may have chosen another folder`() {
        assertEquals("answered", backups().answer("choose"))

        assertEquals(listOf("answer choose", "settle"), calls)
    }

    @Test
    fun `settles it after a change of settings, on a thread that may read files`() {
        val settlings = LaterExecutor()

        backups(settlings).apply { jobEnded() }.syncJob()

        val onTheCallingThread = calls.toList()
        settlings.runAll()
        assertEquals(listOf("period", "schedule 0"), onTheCallingThread)
        assertEquals(listOf("period", "schedule 0", "settle"), calls)
    }

    @Test
    fun `notes and settles a run the engine could not make`() {
        engine.isBroken = true

        assertEquals(null, backups().backUpIfDue())

        assertEquals(listOf("run", "note", "settle"), calls)
        assertEquals(listOf("backup_failed reason=unable_to_process"), lines)
    }

    @Test
    fun `logs what could not be settled by its own name, and goes on`() {
        val stopped = StoppedBackups(Executor(Runnable::run), log) { error("unreadable") }

        stopped.settle(ZonedDateTime.now())
        stopped.settleSoon(ZonedDateTime.now())

        assertEquals(List(2) { "stopped_backups_not_settled reason=unknown" }, lines)
    }
}
