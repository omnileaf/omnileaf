package app.omnileaf

import java.time.Duration

/** Work shorter than this is over before a notification could be read, and Android holds back only the first in two minutes. */
internal val WORTH_KEEPING_AFTER: Duration = Duration.ofSeconds(2)

/** Android drops a notification's updates that come faster than it likes. */
internal val BETWEEN_UPDATES: Duration = Duration.ofSeconds(1)

/** Longer than any step may take, and well inside the hours Android grants. */
internal val LONGEST_KEPT: Duration = Duration.ofHours(1)

/** The foreground service that keeps the app's process going while it is away, and shows the work. */
internal interface KeepingService {
    /** Asks for the service, answering whether Android let it start. */
    fun start(): Boolean

    fun show(progress: WorkProgress)

    fun stop()
}

/** Keeps the process going for long backup work, and tells how work ended while the app was away; it does none of the work. */
internal class BackupWorkKeeper(
    private val delays: Delays,
    private val service: KeepingService,
    private val notices: ResultNotices,
    private val isInFront: () -> Boolean,
) {
    private enum class Keeping {
        NOT_YET,
        SOON,
        KEPT,
        LET_GO,
    }

    /** The work the service shows, or none once it should go. */
    var progress: WorkProgress? = null
        private set
    private var results = emptySet<WorkResult>()
    private var keeping = Keeping.NOT_YET
    private var shown: WorkProgress? = null
    private var isResting = false
    private var waits = emptyList<() -> Unit>()

    fun tell(next: BackupWorkTold) {
        tellResults(next.results)
        progress = next.running
        when {
            next.running == null -> workEnded()
            keeping == Keeping.NOT_YET -> keepSoon()
            keeping == Keeping.KEPT -> showOnceRested()
            else -> Unit
        }
    }

    /** Shows the work again, since Android drops what was shown before it was allowed and work with no end known shows no change. */
    fun mayShow() {
        if (keeping == Keeping.KEPT) progress?.let(service::show)
    }

    /** Android started the service and would not have it in front, so the work goes on without it. */
    fun refused() = letGo()

    fun timedOut() = letGo()

    private fun tellResults(next: Set<WorkResult>) {
        (results - next).forEach(notices::withdraw)
        val ended = next - results
        results = next
        if (ended.isNotEmpty() && !isInFront()) ended.forEach(notices::post)
    }

    private fun keepSoon() {
        keeping = Keeping.SOON
        after(WORTH_KEEPING_AFTER) {
            shown = progress
            if (service.start()) {
                keeping = Keeping.KEPT
                after(LONGEST_KEPT, ::letGo)
            } else {
                keeping = Keeping.LET_GO
            }
        }
    }

    private fun showOnceRested() {
        val next = progress
        if (isResting || next == null || next == shown) return
        shown = next
        service.show(next)
        isResting = true
        after(BETWEEN_UPDATES) {
            isResting = false
            showOnceRested()
        }
    }

    private fun workEnded() {
        letGo()
        keeping = Keeping.NOT_YET
    }

    private fun letGo() {
        waits.forEach { cancel -> cancel() }
        waits = emptyList()
        isResting = false
        if (keeping == Keeping.KEPT) service.stop()
        keeping = Keeping.LET_GO
    }

    private fun after(
        wait: Duration,
        action: () -> Unit,
    ) {
        waits = waits + delays.start(wait.toMillis(), action)
    }
}
