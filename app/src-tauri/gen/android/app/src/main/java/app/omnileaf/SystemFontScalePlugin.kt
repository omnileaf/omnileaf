package app.omnileaf

import android.app.Activity
import android.content.res.Configuration
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@InvokeArg
class WatchingFontScale {
    lateinit var channel: Channel
}

@TauriPlugin
class SystemFontScalePlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private var changes: FontScaleChanges? = null

    @Command
    fun watch(invoke: Invoke) {
        val channel = invoke.parseArgs(WatchingFontScale::class.java).channel
        val following = FontScaleChanges { textZoom -> channel.sendObject(textZoom) }
        changes = following
        follow(activity.resources.configuration)
        invoke.resolve()
    }

    override fun onDestroy(activity: AppCompatActivity) {
        changes = null
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        follow(newConfig)
    }

    private fun follow(configuration: Configuration) {
        changes?.follow(configuration.fontScale)
    }
}
