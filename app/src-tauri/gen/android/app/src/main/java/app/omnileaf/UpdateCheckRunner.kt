package app.omnileaf

import java.util.concurrent.Executor

internal sealed interface CheckRun {
    data class Ended(
        val result: CheckResult?,
    ) : CheckRun

    data class Broke(
        val bug: RuntimeException,
    ) : CheckRun
}

internal class UpdateCheckRunner(
    val checking: UpdateChecking,
    executor: Executor,
) {
    private val manual = SharedCheck(executor, checking::check)
    private val due = SharedCheck(executor, checking::checkIfDue)

    fun check(answer: (CheckRun) -> Unit) = manual.ask(answer)

    fun checkIfDue(answer: (CheckRun) -> Unit) = due.ask(answer)
}

/** Whoever asks while a check waits or runs gets its answer, so returning over and over on a slow network queues one check. */
private class SharedCheck(
    private val executor: Executor,
    private val check: () -> CheckResult?,
) {
    private val waiting = mutableListOf<(CheckRun) -> Unit>()

    fun ask(answer: (CheckRun) -> Unit) {
        val isFirstWaiting =
            synchronized(waiting) {
                waiting += answer
                waiting.size == 1
            }
        if (!isFirstWaiting) return
        executor.execute {
            var answers = emptyList<(CheckRun) -> Unit>()
            val run =
                try {
                    attempt(check)
                } finally {
                    answers = takeWaiting()
                }
            answers.forEach { it(run) }
        }
    }

    private fun takeWaiting(): List<(CheckRun) -> Unit> = synchronized(waiting) { waiting.toList().also { waiting.clear() } }
}

@Suppress("TooGenericExceptionCaught")
private fun attempt(check: () -> CheckResult?): CheckRun =
    try {
        CheckRun.Ended(check())
    } catch (bug: RuntimeException) {
        CheckRun.Broke(bug)
    }
