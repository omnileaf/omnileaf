package app.omnileaf

import android.content.SharedPreferences
import android.view.ViewTreeObserver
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
    private var lockListener: SharedPreferences.OnSharedPreferenceChangeListener? = null

    /** Only the window in use has focus, so a page still covered then is one Android never said is back in front. */
    private val showsPageOnceFocused =
        ViewTreeObserver.OnWindowFocusChangeListener { hasFocus ->
            if (hasFocus) frontChanged(isInFront = true)
        }

    fun watch() {
        followLock(choices.isOn)
        lockListener = choices.startFollowingIsOn(::followLock)
        activity.window.decorView.viewTreeObserver
            .addOnWindowFocusChangeListener(showsPageOnceFocused)
        activity.onFrontChanged = ::frontChanged
        activity.addOnMultiWindowModeChangedListener { refresh() }
        activity.lifecycle.addObserver(this)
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
    }

    private fun followLock(isOn: Boolean) {
        activity.protectRecents(isOn)
        refresh()
    }
}
