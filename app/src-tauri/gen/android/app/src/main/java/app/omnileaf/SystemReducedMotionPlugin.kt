package app.omnileaf

import android.app.Activity
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

private const val DEFAULT_ANIMATOR_DURATION_SCALE = 1f

@InvokeArg
class WatchingReducedMotion {
    lateinit var channel: Channel
}

/** The WebView takes `prefers-reduced-motion` from the animator duration scale when it is created, so the page is told each change itself. */
@TauriPlugin
class SystemReducedMotionPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private var changes: ReducedMotionChanges? = null
    private var observer: ContentObserver? = null

    @Command
    fun watch(invoke: Invoke) {
        val channel = invoke.parseArgs(WatchingReducedMotion::class.java).channel
        val following = ReducedMotionChanges(::readAnimatorDurationScale) { isRemoved -> channel.sendObject(isRemoved) }
        stopObserving()
        changes = following
        observe(following)
        following.check()
        invoke.resolve()
    }

    override fun onResume(activity: AppCompatActivity) {
        changes?.check()
    }

    override fun onDestroy(activity: AppCompatActivity) {
        stopObserving()
        changes = null
    }

    private fun observe(following: ReducedMotionChanges) {
        val watching =
            object : ContentObserver(Handler(Looper.getMainLooper())) {
                override fun onChange(selfChange: Boolean) {
                    following.check()
                }
            }
        activity.contentResolver.registerContentObserver(
            Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE),
            false,
            watching,
        )
        observer = watching
    }

    private fun stopObserving() {
        observer?.let(activity.contentResolver::unregisterContentObserver)
        observer = null
    }

    private fun readAnimatorDurationScale(): Float =
        Settings.Global.getFloat(
            activity.contentResolver,
            Settings.Global.ANIMATOR_DURATION_SCALE,
            DEFAULT_ANIMATOR_DURATION_SCALE,
        )
}
