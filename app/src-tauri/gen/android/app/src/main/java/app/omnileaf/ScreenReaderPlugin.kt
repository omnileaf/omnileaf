package app.omnileaf

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.view.accessibility.AccessibilityManager
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class ScreenReaderPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    @Command
    fun read(invoke: Invoke) {
        val accessibility: AccessibilityManager? = activity.getSystemService(AccessibilityManager::class.java)
        val status =
            screenReaderStatus(accessibility?.isTouchExplorationEnabled) {
                val spokenServices: List<AccessibilityServiceInfo>? =
                    accessibility?.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_SPOKEN)
                !spokenServices.isNullOrEmpty()
            }
        invoke.resolve(status)
    }
}

internal fun screenReaderStatus(
    touchExplorationEnabled: Boolean?,
    hasSpokenFeedback: () -> Boolean,
): JSObject {
    val running = touchExplorationEnabled == true || (touchExplorationEnabled == false && hasSpokenFeedback())
    return JSObject().put("running", running)
}
