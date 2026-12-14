package app.omnileaf

import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

internal data class ReportFrame(
    val id: String,
    val report: String,
)

internal class ReportScreenshots : DefaultLifecycleObserver {
    private var pending: ReportFrame? = null
    private var image: Pair<ReportFrame, ByteArray>? = null

    @Synchronized
    fun begin(frame: ReportFrame) {
        pending = frame
        image = null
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
        image = frame to png
        return true
    }

    @Synchronized
    fun read(frame: ReportFrame): ByteArray? = image?.takeIf { it.first == frame }?.second

    @Synchronized
    fun discard(id: String) {
        if (pending?.id == id) pending = null
        if (image?.first?.id == id) image = null
    }

    override fun onStop(owner: LifecycleOwner) = clear()

    @Synchronized
    fun clear() {
        pending = null
        image = null
    }
}
