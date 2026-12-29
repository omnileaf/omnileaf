package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private const val WAIT_SECONDS = 5L

class BackupHomesTest {
    private val executor = Executors.newCachedThreadPool()
    private val steps = TimedSteps(executor)

    @Test
    fun `a backup found after the run gave up is not deleted, being another file by then`() {
        val listing = CountDownLatch(1)
        var held = "an automatic backup"

        val isDeleted =
            steps.deleteWhileAwaited(Duration.ofMillis(100), {
                listing.await()
                "backup"
            }) {
                held = ""
                true
            }
        held = "a copy saved by hand"
        listing.countDown()
        executor.shutdown()

        assertEquals(true, executor.awaitTermination(WAIT_SECONDS, TimeUnit.SECONDS))
        assertEquals(false, isDeleted)
        assertEquals("a copy saved by hand", held)
    }

    @Test
    fun `a backup found in time is deleted, and one that is missing or refused is not`() {
        val limit = Duration.ofSeconds(WAIT_SECONDS)

        assertEquals(true, steps.deleteWhileAwaited(limit, { "backup" }) { true })
        assertEquals(false, steps.deleteWhileAwaited(limit, { "backup" }) { false })
        assertEquals(false, steps.deleteWhileAwaited(limit, { null as String? }) { true })
        assertEquals(false, steps.deleteWhileAwaited(limit, { "backup" }) { throw SecurityException("refused") })
    }

    @Test
    fun `only the document that was compared is found to be deleted, and only while it holds the backup`() {
        val backup = Contents(3, "backup")
        val held = mutableMapOf("first" to backup, "second" to backup)
        val asked = mutableListOf<Long>()
        val contentsOf = { found: String, limit: Long -> held[found].also { asked += limit } }
        val looked = mutableListOf<String>()
        val next = held.keys.toList().iterator()
        val find = { next.next().also(looked::add) }

        assertEquals("first", findHolding(backup, find, contentsOf))
        assertEquals(listOf("first"), looked)
        assertEquals(listOf(4L), asked)
        held["second"] = Contents(4, "backup")
        assertEquals(null, findHolding(backup, find, contentsOf))
        held["second"] = Contents(3, "another")
        assertEquals(null, findHolding(backup, { "second" }, contentsOf))
        held.remove("second")
        assertEquals(null, findHolding(backup, { "second" }, contentsOf))
        assertEquals(null, findHolding(backup, { null }, contentsOf))
    }

    private val undone = mutableListOf<String>()

    private fun renamed(
        rename: () -> String?,
        nameOf: (String) -> String?,
    ) = renameTo("copy", rename, nameOf, undone::add)

    @Test
    fun `undoes a rename that gave the backup another name`() {
        assertEquals(RENAMED, renamed({ "document" }, { "copy" }))
        assertEquals(RENAMED, renamed({ "document" }, { null }))
        assertEquals(NOT_RENAMED, renamed({ null }, { "copy" }))
        assertEquals(emptyList<String>(), undone)

        assertEquals(NOT_RENAMED, renamed({ "document" }, { "copy (1)" }))
        assertEquals(listOf("document"), undone)
    }

    @Test
    fun `only a provider that refuses the rename itself cannot hold backups`() {
        val refuses = { throw UnsupportedOperationException("never") }

        assertEquals(RENAME_REFUSED, renamed(refuses) { "copy" })
        assertEquals(RENAMED, renamed({ "document" }) { refuses() })
        assertEquals(emptyList<String>(), undone)
    }
}
