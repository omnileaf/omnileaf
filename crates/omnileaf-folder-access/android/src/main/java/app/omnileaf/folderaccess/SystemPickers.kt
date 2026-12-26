package app.omnileaf.folderaccess

import android.app.Activity
import android.app.Application
import android.os.Bundle
import app.tauri.plugin.Invoke
import app.tauri.plugin.PluginManager

/** Every system picker the app opens, whichever screen or plugin opened it, used from the main thread alone. */
public object SystemPickers {
    private val pickers = OpenPickers<Activity>()
    private var isWatching = false

    /** Notes the picker just opened for [invoke], to be answered by [leave] once Android can no longer hand its answer to any screen. */
    public fun opened(
        invoke: Invoke,
        leave: () -> Unit,
    ) {
        val screen = PluginManager.activity ?: return leave()
        if (!isWatching) {
            isWatching = true
            screen.application.registerActivityLifecycleCallbacks(Screens)
        }
        pickers.opened(invoke.id, screen, leave)
    }

    /** Whether the picker opened for [invoke] was still waiting for the answer that came, which is to be ignored otherwise. */
    public fun answered(invoke: Invoke): Boolean = pickers.answered(invoke.id)

    private object Screens : Application.ActivityLifecycleCallbacks {
        override fun onActivityCreated(
            activity: Activity,
            savedInstanceState: Bundle?,
        ) = pickers.screenMade(activity, isRebuilt = savedInstanceState != null)

        override fun onActivityDestroyed(activity: Activity) = pickers.screenDestroyed(activity, isClosedForGood = activity.isFinishing)

        override fun onActivityStarted(activity: Activity) = Unit

        override fun onActivityResumed(activity: Activity) = Unit

        override fun onActivityPaused(activity: Activity) = Unit

        override fun onActivityStopped(activity: Activity) = Unit

        override fun onActivitySaveInstanceState(
            activity: Activity,
            outState: Bundle,
        ) = Unit
    }
}
