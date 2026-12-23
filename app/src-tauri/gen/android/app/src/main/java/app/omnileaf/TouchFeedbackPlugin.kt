package app.omnileaf

import android.app.Activity
import androidx.core.view.HapticFeedbackConstantsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

@InvokeArg
class TouchResponse {
    var feedback: String? = null
}

@TauriPlugin
class TouchFeedbackPlugin(
    activity: Activity,
) : Plugin(activity) {
    @Command
    fun play(invoke: Invoke) {
        val feedback =
            hapticConstant(invoke.parseArgs(TouchResponse::class.java).feedback)
                ?: return invoke.reject("unknown touch feedback")
        val shownActivity = PluginManager.activity as? MainActivity
        shownActivity?.runOnUiThread { shownActivity.touchFeedback?.play(feedback) }
        invoke.resolve()
    }
}

internal fun hapticConstant(feedback: String?): Int? =
    when (feedback) {
        "toggleOn" -> HapticFeedbackConstantsCompat.TOGGLE_ON
        "toggleOff" -> HapticFeedbackConstantsCompat.TOGGLE_OFF
        "selection" -> HapticFeedbackConstantsCompat.SEGMENT_TICK
        "confirm" -> HapticFeedbackConstantsCompat.CONFIRM
        else -> null
    }
