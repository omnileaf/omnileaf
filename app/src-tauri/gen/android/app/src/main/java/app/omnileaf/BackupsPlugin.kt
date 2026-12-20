package app.omnileaf

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@TauriPlugin
class BackupsPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val backups = BackgroundBackups(activity)

    @Command
    fun syncJob(invoke: Invoke) {
        backups.syncJob()
        invoke.resolve()
    }

    @Command
    fun backUpIfDue(invoke: Invoke) {
        backups.backUpSoon()
        invoke.resolve()
    }
}
