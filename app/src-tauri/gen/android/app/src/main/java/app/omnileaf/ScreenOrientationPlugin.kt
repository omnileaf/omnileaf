package app.omnileaf

import android.app.Activity
import android.os.Build
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

@InvokeArg
class Turning {
    var orientation: String? = null
}

@TauriPlugin
class ScreenOrientationPlugin(
    activity: Activity,
) : Plugin(activity) {
    @Command
    fun turn(invoke: Invoke) {
        val turning = invoke.parseArgs(Turning::class.java)
        val orientation = screenOrientationFromCommand(turning.orientation) ?: return invoke.reject("unknown screen orientation")
        val shownActivity =
            PluginManager.activity as? MainActivity
                ?: return invoke.reject("no activity is showing the app")
        shownActivity.runOnUiThread {
            val supportsManual = shownActivity.supportsReaderOrientation()
            try {
                if (supportsManual || orientation == ScreenOrientation.FollowDevice || orientation == ScreenOrientation.PortraitOnPhones) {
                    shownActivity.orient(orientation)
                }
                invoke.resolve(JSObject().put("supportsManualOrientation", supportsManual))
            } catch (error: IllegalStateException) {
                invoke.reject("could not turn the screen", error)
            }
        }
    }
}

private fun Activity.supportsReaderOrientation(): Boolean {
    val bounds = windowManager.maximumWindowMetrics.bounds
    val shortestSideDp = minOf(bounds.width(), bounds.height()) / resources.displayMetrics.density
    return supportsManualOrientation(Build.VERSION.SDK_INT, shortestSideDp.toInt(), isInMultiWindowMode)
}
