package app.omnileaf

import android.content.Context
import android.os.SystemClock

internal object AppLocks {
    val state = LockState(SystemClock::elapsedRealtime)
    private var screenOff: ScreenOff? = null

    /** Listens until the process ends, because a share can outlive the screen it was made on. */
    fun listenForScreenOff(context: Context) {
        if (screenOff != null) return
        screenOff = ScreenOff(state::screenWentOff).also { it.startListening(context.applicationContext) }
    }
}
