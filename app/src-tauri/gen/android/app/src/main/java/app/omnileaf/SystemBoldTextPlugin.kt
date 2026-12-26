package app.omnileaf

import android.app.Activity
import android.content.res.Configuration
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@TauriPlugin
class SystemBoldTextPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private var changes: BoldTextChanges? = null

    @Command
    fun watch(invoke: Invoke) {
        val channel = invoke.parseArgs(Watching::class.java).channel
        val following = BoldTextChanges { isBold -> channel.sendObject(isBold) }
        changes = following
        follow(activity.applicationContext.resources.configuration)
        invoke.resolve()
    }

    override fun onDestroy(activity: AppCompatActivity) {
        if (activity.isLastShown()) changes = null
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        follow(newConfig)
    }

    private fun follow(configuration: Configuration) {
        changes?.follow(configuration.fontWeightAdjustment)
    }
}
