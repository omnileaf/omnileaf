package app.omnileaf

import java.util.concurrent.ConcurrentHashMap

/** The fetches under way by the file each one writes, so a cancel reaches that fetch alone and only until it ends. */
internal class BackupFetches {
    private val underWay = ConcurrentHashMap<String, BackupFetch>()

    fun begin(path: String): BackupFetch = BackupFetch { underWay.remove(path) }.also { underWay[path] = it }

    fun cancel(path: String) {
        underWay[path]?.cancel()
    }
}

/** One fetch, whose wait for the provider a cancel ends at once, however late the provider still answers. */
internal class BackupFetch(
    private val ended: () -> Unit,
) {
    private var waiting: Thread? = null
    private var isCancelled = false

    /** Runs [copy] on this thread, never at all once cancelled, and leaves the thread free of the cancel for its next work. */
    fun run(copy: () -> BackupTransfer): BackupTransfer {
        if (!starts()) return BackupTransfer.Cancelled
        val copied = runCatching(copy)
        return if (endsCancelled()) BackupTransfer.Cancelled else copied.getOrThrow()
    }

    @Synchronized
    fun cancel() {
        isCancelled = true
        waiting?.interrupt()
    }

    @Synchronized
    private fun starts(): Boolean {
        if (isCancelled) ended() else waiting = Thread.currentThread()
        return !isCancelled
    }

    @Synchronized
    private fun endsCancelled(): Boolean {
        waiting = null
        ended()
        if (isCancelled) Thread.interrupted()
        return isCancelled
    }
}
