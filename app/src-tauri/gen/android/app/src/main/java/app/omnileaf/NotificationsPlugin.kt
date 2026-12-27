package app.omnileaf

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

private const val NOTIFICATIONS = "notifications"

@InvokeArg
class BackupWordsArgs {
    var words: Map<String, String> = emptyMap()
}

/** Tells whether the app may show notifications and asks Android for them, in every build. */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = NOTIFICATIONS)])
class NotificationsPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private val context = activity.applicationContext
    private val asking = NotificationAsking(UpdateState(PreferencesUpdateStore(context)))
    private val prompt = NotificationPrompt(activity, asking)

    @Command
    fun access(invoke: Invoke) = resolveAccess(invoke)

    @Command
    fun ask(invoke: Invoke) {
        if (prompt.permission() == null) return resolveAccess(invoke)
        prompt.opens()
        requestPermissionForAlias(NOTIFICATIONS, invoke, ::answered.name)
    }

    @PermissionCallback
    fun answered(invoke: Invoke) {
        prompt.answered()
        resolveAccess(invoke)
    }

    @Command
    fun rememberBackupWords(invoke: Invoke) {
        if (!BackupNoticeWords.of(context).remember(invoke.parseArgs(BackupWordsArgs::class.java).words)) {
            return invoke.reject("a notification of backup work needs all of its words")
        }
        BackupNotifications(context).channels.rename()
        invoke.resolve()
    }

    private fun resolveAccess(invoke: Invoke) {
        val canShow = context.getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() == true
        invoke.resolve(JSObject().put("access", asking.access(canShow, prompt.permission()).id))
    }
}
