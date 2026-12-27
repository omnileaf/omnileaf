package app.omnileaf

import android.Manifest
import android.app.Activity
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.time.Instant

private const val NOTIFICATIONS = "notifications"

@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = NOTIFICATIONS)])
class UpdateNoticesPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val context = activity.applicationContext
    private val notices = UpdateNotifications(context)
    private val words = RememberedNoticeWords(PreferencesUpdateStore(context))
    private val state = UpdateState(PreferencesUpdateStore(context))
    private val asking = NotificationAsking(state)
    private val prompt = NotificationPrompt(activity, asking)
    private val switch =
        UpdateNoticeSwitch(
            state,
            BackgroundUpdateCheck(SystemUpdateCheckJobs(context), UpdateCheckBuild.CURRENT),
            notices,
            PackageInstalledRelease(context),
        )

    override fun load(webView: WebView) {
        switch.resync(Instant.now())
    }

    @Command
    fun read(invoke: Invoke) {
        invoke.resolve(JSObject().put("isOn", switch.isOn).put("canShow", notices.canShow()))
    }

    @Command
    fun turnOn(invoke: Invoke) {
        if (prompt.permission() == null) return resolve(invoke, turningWithoutAsking(notices.canShow()))
        prompt.opens()
        requestPermissionForAlias(NOTIFICATIONS, invoke, ::notificationsAnswered.name)
    }

    @PermissionCallback
    fun notificationsAnswered(invoke: Invoke) {
        prompt.answered()
        val answer = prompt.permission() ?: NotificationPermission.ALLOWED
        resolve(invoke, turningAfterAsking(answer, notices.canShow(), asking.hasRefused))
    }

    @Command
    fun turnOff(invoke: Invoke) {
        switch.turnOff()
        invoke.resolve()
    }

    @Command
    fun rememberWords(invoke: Invoke) {
        val handed = UpdateNoticeWords.from(invoke.parseArgs(HandedNoticeWords::class.java))
        if (!handed.isComplete) {
            return invoke.reject("the update notice needs all of its words and a place for the version")
        }
        words.remember(handed)
        invoke.resolve()
    }

    private fun resolve(
        invoke: Invoke,
        turning: UpdateNoticeTurning,
    ) {
        invoke.resolve(JSObject().put("turning", switch.settle(turning).id))
    }
}
