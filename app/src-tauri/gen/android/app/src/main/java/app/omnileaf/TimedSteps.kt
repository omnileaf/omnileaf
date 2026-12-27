package app.omnileaf

import java.time.Duration
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

/** A thread per provider step that is still running, so a step that hangs never delays the next run's steps. */
private val PROVIDER_STEPS: ExecutorService =
    Executors.newCachedThreadPool { run -> Thread(run, "backup-provider-step").apply { isDaemon = true } }

/** Runs each documents-provider step on a thread the run can stop waiting for, so a hung provider never holds it long. */
internal class TimedSteps(
    private val executor: ExecutorService = PROVIDER_STEPS,
) {
    /** The answer, or null once [limit] passed or the wait was interrupted, which stops the step; [late] undoes a later answer. */
    fun <T : Any> run(
        limit: Duration,
        step: () -> T?,
        late: (T) -> Unit = {},
    ): T? {
        val claimed = AtomicBoolean(false)
        val answer =
            executor.submit(
                Callable {
                    val answered = step()
                    if (answered != null && !claimed.compareAndSet(false, true)) late(answered)
                    answered
                },
            )
        return try {
            answer.get(limit.toNanos(), TimeUnit.NANOSECONDS)
        } catch (_: TimeoutException) {
            if (claimed.compareAndSet(false, true)) null else answer.get()
        } catch (_: ExecutionException) {
            null
        } catch (_: InterruptedException) {
            val isGivenUp = claimed.compareAndSet(false, true)
            if (isGivenUp) answer.cancel(true)
            val inTime = if (isGivenUp) null else answer.get()
            Thread.currentThread().interrupt()
            inTime
        }
    }
}
