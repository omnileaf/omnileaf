package app.omnileaf

import android.content.SharedPreferences
import android.view.View
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

/** Keeps the page off the recent apps card while the app lock is on, however recent apps is opened. */
internal class RecentsGuard(
    private val activity: OneWindowActivity,
    private val pageColour: () -> Int,
) : DefaultLifecycleObserver {
    private val choices = AppLockChoices(activity.applicationContext)
    private val rule = RecentsCoverRule()
    private val cover = RecentsCover(activity)
    private val signals = RecentsSignals(rule, ViewDelays(activity.window.decorView), ::refresh)
    private val requests = RecentsRequests(activity, signals::recentsAskedFor)
    private var lockListener: SharedPreferences.OnSharedPreferenceChangeListener? = null

    fun watch() {
        followLock(choices.isOn)
        lockListener = choices.startFollowingIsOn(::followLock)
        activity.window.decorView.viewTreeObserver
            .addOnWindowFocusChangeListener(signals::focusChanged)
        activity.onFrontChanged = signals::frontChanged
        activity.addOnMultiWindowModeChangedListener { refresh() }
        activity.lifecycle.addObserver(this)
        requests.startListening()
    }

    private fun refresh() {
        if (rule.hidesPage(choices.isOn, activity.isInMultiWindowMode)) cover.show(pageColour()) else cover.hide()
    }

    fun askedForPermission() {
        rule.askedForPermission()
    }

    fun permissionAnswered() {
        rule.permissionAnswered()
    }

    override fun onDestroy(owner: LifecycleOwner) {
        lockListener?.let(choices::stopFollowing)
        lockListener = null
        requests.stopListening()
        signals.stop()
    }

    private fun followLock(isOn: Boolean) {
        activity.protectRecents(isOn)
        refresh()
    }
}

private class ViewDelays(
    private val view: View,
) : Delays {
    override fun start(
        waitMs: Long,
        action: () -> Unit,
    ): () -> Unit {
        val run = Runnable(action)
        view.postDelayed(run, waitMs)
        return { view.removeCallbacks(run) }
    }
}
