package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val WAIT_SECONDS = 5L
private val SHORT_LIMIT: Duration = Duration.ofMillis(50)

class TimedStepsTest {
    private val steps = TimedSteps()

    @Test
    fun `answers a step that finishes in time`() {
        assertEquals("listed", steps.run(Duration.ofSeconds(WAIT_SECONDS), { "listed" }))
    }

    @Test
    fun `gives up on a step that hangs and undoes its late answer`() {
        val release = CountDownLatch(1)
        val undone = CountDownLatch(1)
        var lateAnswer: String? = null

        val answer =
            steps.run(SHORT_LIMIT, {
                release.await()
                "written"
            }) { late ->
                lateAnswer = late
                undone.countDown()
            }
        release.countDown()

        assertEquals(true, undone.await(WAIT_SECONDS, TimeUnit.SECONDS))
        assertEquals(null to "written", answer to lateAnswer)
    }

    @Test
    fun `gives every step its own limit, so a step after one that hung still runs`() {
        val hung = CountDownLatch(1)
        steps.run(SHORT_LIMIT, { hung.await() })

        val next = steps.run(Duration.ofSeconds(WAIT_SECONDS), { "renamed" })
        hung.countDown()

        assertEquals("renamed", next)
    }

    @Test
    fun `stops a step whose wait is interrupted and undoes its late answer`() {
        val began = CountDownLatch(1)
        val undone = CountDownLatch(1)
        var answer: String? = "not answered"
        var isStillInterrupted = false
        val waiting =
            Thread {
                answer =
                    steps.run(Duration.ofSeconds(WAIT_SECONDS), {
                        began.countDown()
                        untilInterrupted()
                        "written"
                    }) { undone.countDown() }
                isStillInterrupted = Thread.interrupted()
            }
        waiting.start()

        began.await()
        waiting.interrupt()
        waiting.join()

        assertEquals(null to true, answer to isStillInterrupted)
        assertEquals(true, undone.await(WAIT_SECONDS, TimeUnit.SECONDS))
    }

    private fun untilInterrupted() {
        try {
            CountDownLatch(1).await()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }
}
