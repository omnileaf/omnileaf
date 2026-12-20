package app.omnileaf

import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

private val reportWorker =
    ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(1)) { work ->
        Thread(work, "report-worker").apply { isDaemon = true }
    }

internal fun runReportWork(work: () -> Unit): Boolean =
    try {
        reportWorker.execute(work)
        true
    } catch (_: RejectedExecutionException) {
        false
    }
