package app.omnileaf

import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

internal data class ReportFrame(
    val id: String,
    val report: String,
)

private const val KEPT_IMAGES = 2

/** Holds the picture in use and the one being checked, so a retake that is cancelled leaves the earlier picture to be saved. */
internal class ReportScreenshots : DefaultLifecycleObserver {
    private var pending: ReportFrame? = null
    private val images = ArrayDeque<Pair<ReportFrame, ByteArray>>()

    @Synchronized
    fun begin(frame: ReportFrame) {
        pending = frame
    }

    @Synchronized
    fun isWaitingFor(frame: ReportFrame): Boolean = pending == frame

    @Synchronized
    fun keep(
        frame: ReportFrame,
        png: ByteArray,
    ): Boolean {
        if (pending != frame) return false
        pending = null
        images.addLast(frame to png)
        while (images.size > KEPT_IMAGES) images.removeFirst()
        return true
    }

    @Synchronized
    fun read(frame: ReportFrame): ByteArray? = images.firstOrNull { it.first == frame }?.second

    @Synchronized
    fun discard(id: String) {
        if (pending?.id == id) pending = null
        images.removeAll { it.first.id == id }
    }

    override fun onStop(owner: LifecycleOwner) = cancelPending()

    @Synchronized
    fun cancelPending() {
        pending = null
    }

    @Synchronized
    fun clear() {
        pending = null
        images.clear()
    }
}
