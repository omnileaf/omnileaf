package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val WAIT_SECONDS = 5L

class TimedStepsTest {
    @Test
    fun `answers a step that finishes in time`() {
        val steps = TimedSteps(Duration.ofSeconds(WAIT_SECONDS))

        assertEquals("listed", steps.run({ "listed" }))
    }

    @Test
    fun `gives up on a step that hangs and undoes its late answer`() {
        val steps = TimedSteps(Duration.ofMillis(50))
        val release = CountDownLatch(1)
        val undone = CountDownLatch(1)
        var lateAnswer: String? = null

        val answer =
            steps.run({
                release.await()
                "created"
            }) { late ->
                lateAnswer = late
                undone.countDown()
            }
        release.countDown()

        assertEquals(true, undone.await(WAIT_SECONDS, TimeUnit.SECONDS))
        assertEquals(null to "created", answer to lateAnswer)
    }

    @Test
    fun `runs no step once the run's time is up`() {
        var clock = 0L
        val steps = TimedSteps(Duration.ofNanos(10), now = { clock })
        clock = 10
        var ran = false

        val answer = steps.run({ ran = true })

        assertEquals(null to false, answer to ran)
    }
}
