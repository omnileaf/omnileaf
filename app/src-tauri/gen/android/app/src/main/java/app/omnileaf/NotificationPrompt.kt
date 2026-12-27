package app.omnileaf

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.plugin.PluginManager

/** Android's one prompt for notifications, as each feature that shows some opens it. */
internal class NotificationPrompt(
    private val activity: Activity,
    private val asking: NotificationAsking,
) {
    private val shownScreen: MainActivity?
        get() = PluginManager.activity as? MainActivity

    /** How the permission stands, or null below Android 13, which has none to ask for. */
    fun permission(): NotificationPermission? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
        val permission = Manifest.permission.POST_NOTIFICATIONS
        return when {
            ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED -> NotificationPermission.ALLOWED
            ActivityCompat.shouldShowRequestPermissionRationale(activity, permission) -> NotificationPermission.REFUSED_ONCE
            else -> NotificationPermission.NOT_ALLOWED
        }
    }

    fun opens() {
        asking.learn(permission())
        shownScreen?.recentsGuard?.askedForPermission()
    }

    fun answered() {
        shownScreen?.recentsGuard?.permissionAnswered()
        asking.learn(permission())
    }
}
