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

/** Gives all documents-provider steps of one backup run one time limit, so a hung provider never holds the run long. */
internal class TimedSteps(
    budget: Duration,
    private val now: () -> Long = System::nanoTime,
    private val executor: ExecutorService = PROVIDER_STEPS,
) {
    private val deadline = now() + budget.toNanos()

    /** The step's answer, or null once the time is up; an answer that comes later is handed to [late], which undoes it. */
    fun <T : Any> run(
        step: () -> T?,
        late: (T) -> Unit = {},
    ): T? {
        val left = deadline - now()
        if (left <= 0) return null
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
            answer.get(left, TimeUnit.NANOSECONDS)
        } catch (_: TimeoutException) {
            if (claimed.compareAndSet(false, true)) null else answer.get()
        } catch (_: ExecutionException) {
            null
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            null
        }
    }
}
