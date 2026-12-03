package app.omnileaf

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

@TauriPlugin
class VolumeKeysPlugin(
    activity: Activity,
) : Plugin(activity) {
    @Command
    fun capture(invoke: Invoke) {
        val channel = invoke.parseArgs(Watching::class.java).channel
        val shownActivity =
            PluginManager.activity as? MainActivity
                ?: return invoke.reject("no activity is showing the app")
        shownActivity.runOnUiThread { shownActivity.volumeKeys.capture { turn -> channel.sendObject(turn.message) } }
        invoke.resolve()
    }

    @Command
    fun release(invoke: Invoke) {
        val shownActivity = PluginManager.activity as? MainActivity
        shownActivity?.runOnUiThread { shownActivity.volumeKeys.release() }
        invoke.resolve()
    }
}
