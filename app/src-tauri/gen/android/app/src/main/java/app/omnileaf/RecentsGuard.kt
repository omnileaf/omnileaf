package app.omnileaf

import android.content.SharedPreferences
import android.view.ViewTreeObserver
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

/** Recent apps takes the focus well within this, unless it does not open after all. */
private const val RECENTS_OPENS_WITHIN_MS = 1_000L

/** Keeps the page off the recent apps card while the app lock is on, however recent apps is opened. */
internal class RecentsGuard(
    private val activity: OneWindowActivity,
    private val pageColour: () -> Int,
) : DefaultLifecycleObserver {
    private val choices = AppLockChoices(activity.applicationContext)
    private val rule = RecentsCoverRule()
    private val cover = RecentsCover(activity)
    private val requests = RecentsRequests(activity, ::recentsAskedFor)
    private val endWait =
        Runnable {
            rule.recentsWaitEnded()
            refresh()
        }
    private var lockListener: SharedPreferences.OnSharedPreferenceChangeListener? = null

    /** Only the window in use has focus, so a page still covered then is one Android never said is back in front. */
    private val followsFocus =
        ViewTreeObserver.OnWindowFocusChangeListener { hasFocus ->
            if (hasFocus) rule.cameToTheFront() else rule.lostFocus()
            refresh()
        }

    fun watch() {
        followLock(choices.isOn)
        lockListener = choices.startFollowingIsOn(::followLock)
        activity.window.decorView.viewTreeObserver
            .addOnWindowFocusChangeListener(followsFocus)
        activity.onFrontChanged = ::frontChanged
        activity.addOnMultiWindowModeChangedListener { refresh() }
        activity.lifecycle.addObserver(this)
        requests.startListening()
    }

    private fun recentsAskedFor() {
        rule.recentsAskedFor()
        refresh()
        activity.window.decorView.removeCallbacks(endWait)
        activity.window.decorView.postDelayed(endWait, RECENTS_OPENS_WITHIN_MS)
    }

    private fun frontChanged(isInFront: Boolean) {
        if (isInFront) rule.cameToTheFront() else rule.leftTheFront()
        refresh()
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
    }

    private fun followLock(isOn: Boolean) {
        activity.protectRecents(isOn)
        refresh()
    }
}
