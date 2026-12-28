package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.InputStream
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private const val WAIT_SECONDS = 5L
private val AMPLE: Duration = Duration.ofMinutes(1)

class BackupFetchesTest {
    @get:Rule
    val cache = TemporaryFolder()

    private val fetches = BackupFetches()
    private val backup = ByteArray(DEFAULT_BUFFER_SIZE * 2) { it.toByte() }

    /** A provider that hands over its first bytes and then nothing until it is let go, whether or not anybody still waits. */
    private class SlowProvider(
        private val whole: ByteArray,
    ) {
        val isReading = CountDownLatch(1)
        val mayGoOn = CountDownLatch(1)

        fun open(): InputStream =
            object : InputStream() {
                private var at = 0

                override fun read(): Int {
                    if (at == DEFAULT_BUFFER_SIZE) waitWhateverHappens()
                    return if (at < whole.size) whole[at++].toInt() and 0xff else -1
                }
            }

        private fun waitWhateverHappens() {
            isReading.countDown()
            var wasInterrupted = false
            while (mayGoOn.count > 0) {
                try {
                    mayGoOn.await()
                } catch (_: InterruptedException) {
                    wasInterrupted = true
                }
            }
            if (wasInterrupted) Thread.currentThread().interrupt()
        }
    }

    private fun copied(
        from: () -> InputStream?,
        staged: File,
        discarded: () -> Unit = {},
    ): BackupTransfer =
        timedCopy(
            TimedSteps(),
            AMPLE,
            { transferBackup(backup.size.toLong(), from, { staged.outputStream() }) },
            {
                staged.delete()
                discarded()
            },
        )

    private fun onAnotherThread(fetch: () -> BackupTransfer): CompletableFuture<BackupTransfer> = CompletableFuture.supplyAsync(fetch)

    @Test
    fun `cancelling ends the wait at once and what still arrives is deleted`() {
        val staged = File(cache.root, "fetched")
        val provider = SlowProvider(backup)
        val deleted = CountDownLatch(1)
        val fetch = fetches.begin(staged.path)
        val answer = onAnotherThread { fetch.run { copied(provider::open, staged, deleted::countDown) } }

        provider.isReading.await()
        fetches.cancel(staged.path)
        val told = answer.get(WAIT_SECONDS, TimeUnit.SECONDS)
        provider.mayGoOn.countDown()

        assertEquals(BackupTransfer.Cancelled, told)
        assertEquals(true, deleted.await(WAIT_SECONDS, TimeUnit.SECONDS))
        assertFalse(staged.exists())
    }

    @Test
    fun `cancelling while the provider opens the file leaves none behind`() {
        val staged = File(cache.root, "fetched")
        val isOpening = CountDownLatch(1)
        val mayOpen = CountDownLatch(1)
        val deleted = CountDownLatch(1)
        val fetch = fetches.begin(staged.path)
        val answer =
            onAnotherThread {
                fetch.run {
                    copied({
                        isOpening.countDown()
                        try {
                            mayOpen.await()
                        } catch (_: InterruptedException) {
                            Unit
                        }
                        backup.inputStream()
                    }, staged, deleted::countDown)
                }
            }

        isOpening.await()
        fetches.cancel(staged.path)

        assertEquals(BackupTransfer.Cancelled, answer.get(WAIT_SECONDS, TimeUnit.SECONDS))
        assertEquals(true, deleted.await(WAIT_SECONDS, TimeUnit.SECONDS))
        assertFalse(staged.exists())
    }

    @Test
    fun `a fetch cancelled before its turn never asks the provider`() {
        val staged = File(cache.root, "fetched")
        val fetch = fetches.begin(staged.path)
        var asked = 0

        fetches.cancel(staged.path)
        val told =
            fetch.run {
                asked++
                copied(backup::inputStream, staged)
            }

        assertEquals(BackupTransfer.Cancelled to 0, told to asked)
        assertFalse(staged.exists())
    }

    @Test
    fun `a cancel that crosses the end of the copy is told as cancelled`() {
        val staged = File(cache.root, "fetched")

        val told =
            fetches.begin(staged.path).run {
                copied(backup::inputStream, staged).also { fetches.cancel(staged.path) }
            }

        assertEquals(BackupTransfer.Cancelled, told)
        assertFalse(Thread.currentThread().isInterrupted)
    }

    @Test
    fun `a cancel after the end reaches neither the file nor the thread's next fetch`() {
        val first = File(cache.root, "first")
        val second = File(cache.root, "second")
        val oneThread: ExecutorService = Executors.newSingleThreadExecutor()
        val provider = SlowProvider(backup)

        val whole = oneThread.submit<BackupTransfer> { fetches.begin(first.path).run { copied(backup::inputStream, first) } }.get()
        val next = oneThread.submit<BackupTransfer> { fetches.begin(second.path).run { copied(provider::open, second) } }
        provider.isReading.await()
        fetches.cancel(first.path)
        provider.mayGoOn.countDown()

        assertEquals(BackupTransfer.Copied to BackupTransfer.Copied, whole to next.get(WAIT_SECONDS, TimeUnit.SECONDS))
        assertArrayEquals(backup, first.readBytes())
        assertArrayEquals(backup, second.readBytes())
        oneThread.shutdown()
    }

    @Test
    fun `a cancel already on its way as the fetch ends leaves the thread's next work alone`() {
        val staged = File(cache.root, "fetched")
        val fetch = fetches.begin(staged.path)

        val told = fetch.run { copied(backup::inputStream, staged) }
        fetch.cancel()
        val isNextInterrupted = Thread.interrupted()

        assertEquals(BackupTransfer.Copied to false, told to isNextInterrupted)
    }

    @Test
    fun `cancelling one fetch leaves the other its file`() {
        val cancelled = File(cache.root, "cancelled")
        val kept = File(cache.root, "kept")
        val providers = listOf(SlowProvider(backup), SlowProvider(backup))
        val deleted = CountDownLatch(1)
        val (first, second) = fetches.begin(cancelled.path) to fetches.begin(kept.path)
        val dropped = onAnotherThread { first.run { copied(providers[0]::open, cancelled, deleted::countDown) } }
        val whole = onAnotherThread { second.run { copied(providers[1]::open, kept) } }

        providers.forEach { it.isReading.await() }
        fetches.cancel(cancelled.path)
        val told = dropped.get(WAIT_SECONDS, TimeUnit.SECONDS)
        providers.forEach { it.mayGoOn.countDown() }

        assertEquals(BackupTransfer.Cancelled, told)
        assertEquals(BackupTransfer.Copied, whole.get(WAIT_SECONDS, TimeUnit.SECONDS))
        assertEquals(true, deleted.await(WAIT_SECONDS, TimeUnit.SECONDS))
        assertEquals(listOf("kept"), cache.root.list()?.toList())
        assertArrayEquals(backup, kept.readBytes())
    }
}
