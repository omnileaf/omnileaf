package app.omnileaf

import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** Long enough for Android to hand an app it had frozen what happened meanwhile, once that app runs again. */
internal val LATE_NEWS_LIMIT = 10.seconds

/** The last trip through a screen Omnileaf opened itself, for news of it that comes only once the app is back. */
internal class LastTrip(
    private val now: () -> Long,
) {
    private var startedAt: Long? = null
    private var endedAt = 0L

    fun ended(startedAt: Long?) {
        this.startedAt = startedAt
        endedAt = now()
    }

    fun forget() {
        startedAt = null
    }

    fun hasJustLasted(lockAfter: LockAfter): Boolean {
        val isJustOver = (now() - endedAt).milliseconds < LATE_NEWS_LIMIT
        return isJustOver && startedAt?.let { (endedAt - it).milliseconds >= lockAfter.delay } == true
    }
}
