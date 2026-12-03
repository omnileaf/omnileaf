package app.omnileaf

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

@TauriPlugin
class OpenWithPlugin(
    activity: Activity,
) : Plugin(activity) {
    @Command
    fun watch(invoke: Invoke) {
        val channel = invoke.parseArgs(Watching::class.java).channel
        val shownActivity =
            PluginManager.activity as? MainActivity
                ?: return invoke.reject("no activity is showing the app")
        shownActivity.launchRequests.watchHandedDocuments { uri -> channel.sendObject(uri) }
        invoke.resolve()
    }
}
