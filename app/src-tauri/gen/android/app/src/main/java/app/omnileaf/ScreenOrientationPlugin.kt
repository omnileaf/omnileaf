package app.omnileaf

import android.app.Activity
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Point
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
            if (orientation.isManual && !shownActivity.supportsReaderOrientation()) {
                invoke.reject("orientation preferences are unavailable in this window")
                return@runOnUiThread
            }
            try {
                shownActivity.orient(orientation)
                invoke.resolve()
            } catch (error: IllegalStateException) {
                invoke.reject("could not turn the screen", error)
            }
        }
    }

    @Command
    fun supported(invoke: Invoke) {
        val shownActivity =
            PluginManager.activity as? MainActivity
                ?: return invoke.reject("no activity is showing the app")
        shownActivity.runOnUiThread {
            invoke.resolve(JSObject().put("supportsManualOrientation", shownActivity.supportsReaderOrientation()))
        }
    }
}

internal fun Activity.supportsReaderOrientation(): Boolean {
    val isTelevision = resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK == Configuration.UI_MODE_TYPE_TELEVISION
    if (isInMultiWindowMode || isTelevision || !packageManager.supportsBothScreenOrientations()) {
        return false
    }
    return window.decorView.display?.let { attachedDisplay ->
        val smallest = Point()
        attachedDisplay.getCurrentSizeRange(smallest, Point())
        val smallestWidthDp = smallest.x / resources.displayMetrics.density
        supportsManualOrientation(Build.VERSION.SDK_INT, smallestWidthDp)
    } ?: false
}

private fun PackageManager.supportsBothScreenOrientations(): Boolean =
    hasSystemFeature(PackageManager.FEATURE_SCREEN_PORTRAIT) &&
        hasSystemFeature(PackageManager.FEATURE_SCREEN_LANDSCAPE)
