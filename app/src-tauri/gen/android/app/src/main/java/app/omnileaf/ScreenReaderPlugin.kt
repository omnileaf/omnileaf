package app.omnileaf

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
        invoke.resolve(screenReaderStatus(accessibility?.isTouchExplorationEnabled))
    }
}

internal fun screenReaderStatus(touchExplorationEnabled: Boolean?): JSObject = JSObject().put("running", touchExplorationEnabled == true)
