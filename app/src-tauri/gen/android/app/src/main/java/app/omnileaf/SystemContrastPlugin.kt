package app.omnileaf

import android.app.Activity
import android.app.UiModeManager
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@TauriPlugin
class SystemContrastPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val context = activity.applicationContext

    /** The system holds on to each one made on Android 14 and later, and through it to the screen it was made for. */
    private val uiModes: UiModeManager by lazy { context.getSystemService(UiModeManager::class.java) }
    private var listener: UiModeManager.ContrastChangeListener? = null

    @Command
    fun watch(invoke: Invoke) {
        val channel = invoke.parseArgs(Watching::class.java).channel
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            follow(channel)
        } else {
            channel.sendObject(SystemContrast.STANDARD.id)
        }
        invoke.resolve()
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun follow(channel: Channel) {
        stopFollowing()
        val following =
            UiModeManager.ContrastChangeListener { level ->
                channel.sendObject(SystemContrast.of(level).id)
            }
        uiModes.addContrastChangeListener(context.mainExecutor, following)
        listener = following
        channel.sendObject(SystemContrast.of(uiModes.contrast).id)
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun stopFollowing() {
        listener?.let(uiModes::removeContrastChangeListener)
        listener = null
    }

    override fun onDestroy(activity: AppCompatActivity) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && activity.isLastShown()) {
            stopFollowing()
        }
    }
}
