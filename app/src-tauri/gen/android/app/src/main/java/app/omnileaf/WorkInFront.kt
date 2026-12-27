package app.omnileaf

import java.time.Duration

/** What the service asks of Android for itself. */
internal interface FrontService {
    /** Asks to come in front showing the work, answering whether Android let it. */
    fun comeInFront(progress: WorkProgress): Boolean

    /** Keeps the phone awake until told to rest, and no longer than [limit]. */
    fun stayAwake(limit: Duration)

    fun rest()

    fun withdrawProgress()

    fun stop()
}

/** How the service lives: in front and awake while there is work, and leaving nothing behind once it ends. */
internal class WorkInFront(
    private val keeper: BackupWorkKeeper,
    private val service: FrontService,
) {
    private var isAwake = false

    fun started() {
        val progress = keeper.progress
        when {
            progress == null -> service.stop()
            service.comeInFront(progress) -> stayAwake()
            else -> keeper.refused()
        }
    }

    /** Android ends an app whose service goes on for more than a few seconds after this. */
    fun timedOut() {
        keeper.timedOut()
        service.stop()
    }

    fun ended() {
        if (isAwake) service.rest()
        isAwake = false
        service.withdrawProgress()
    }

    /** The lock ends by itself after the longest the service may last, so nothing can leave the phone awake. */
    private fun stayAwake() {
        if (isAwake) return
        isAwake = true
        service.stayAwake(LONGEST_KEPT)
    }
}
