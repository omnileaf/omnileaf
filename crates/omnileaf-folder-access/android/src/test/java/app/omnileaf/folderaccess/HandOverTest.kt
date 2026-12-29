package app.omnileaf.folderaccess

import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.Closeable
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.seconds

private const val WAIT_SECONDS = 10L

class HandOverTest {
    private class End : Closeable {
        var closings = 0

        override fun close() {
            closings += 1
        }
    }

    private val ours = End()
    private val theirs = End()

    private fun failure(
        hand: suspend (End) -> Unit = {},
        keep: (End) -> Unit = {},
    ) = runCatching { handOver(ours, theirs, hand, keep) }.exceptionOrNull()

    private fun assertBothClosed() = assertEquals(1 to 1, ours.closings to theirs.closings)

    @Test
    fun `keeps its own end open once the other is handed over`() {
        val kept = handOver(ours, theirs, {}, { it })

        assertEquals(ours, kept)
        assertEquals(0 to 1, ours.closings to theirs.closings)
    }

    @Test
    fun `closes both ends when it is interrupted before the helper has the other`() {
        val isHanding = CountDownLatch(1)
        val beside = Executors.newSingleThreadExecutor()
        val handing =
            beside.submit<Throwable?> {
                failure({
                    isHanding.countDown()
                    awaitCancellation()
                })
            }
        isHanding.await()

        beside.shutdownNow()

        val failure = handing.get(WAIT_SECONDS, TimeUnit.SECONDS)
        assertTrue("$failure", failure is InterruptedException)
        assertBothClosed()
    }

    @Test
    fun `closes both ends when the helper ends or never starts`() {
        for (refusal in listOf(HelperEnded(), CallTimedOut(1.seconds))) {
            val (before, failure) = (ours.closings to theirs.closings) to failure({ throw refusal })

            assertEquals(refusal, (failure as IOException).cause)
            assertEquals(before.first + 1 to before.second + 1, ours.closings to theirs.closings)
        }
    }

    @Test
    fun `closes both ends when its own cannot be used`() {
        val failure = failure(keep = { error("no limit could be set") })

        assertTrue("$failure", failure is IllegalStateException)
        assertBothClosed()
    }
}
