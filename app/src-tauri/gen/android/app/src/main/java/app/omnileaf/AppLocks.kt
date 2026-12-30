package app.omnileaf

import android.content.Context
import android.os.SystemClock

internal object AppLocks {
    val state = LockState(SystemClock::elapsedRealtime)
    private var screenOff: ScreenOff? = null
    private var coverShown: (() -> Unit)? = null

    /** Listens until the process ends, because a share can outlive the screen it was made on. */
    fun listenForScreenOff(context: Context) {
        if (screenOff != null) return
        val choices = AppLockChoices(context.applicationContext)
        screenOff =
            ScreenOff { isMaybeLate ->
                if (state.screenWentOff(isMaybeLate, choices.isOn, choices.lockAfter)) coverShown?.invoke()
            }.also { it.startListening(context.applicationContext) }
    }

    fun nowShows(cover: () -> Unit) {
        coverShown = cover
    }

    fun noLongerShows(cover: () -> Unit) {
        if (coverShown === cover) coverShown = null
    }
}
