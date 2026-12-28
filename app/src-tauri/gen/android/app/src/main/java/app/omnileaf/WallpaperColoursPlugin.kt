package app.omnileaf

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class WallpaperColoursPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val context = activity.applicationContext

    @Command
    fun read(invoke: Invoke) {
        val scheme =
            context.readWallpaperScheme()
                ?: return invoke.reject("Android's wallpaper colours are unavailable")
        invoke.resolve(JSObject().put("colours", scheme.toJson()))
    }
}

private fun WallpaperScheme.toJson(): JSObject =
    JSObject()
        .put("light", rolesJson { it.light })
        .put("dark", rolesJson { it.dark })

private fun WallpaperScheme.rolesJson(colourIn: (ThemedColour) -> Int): JSObject =
    roles.entries.fold(JSObject()) { json, (role, colour) -> json.put(role.id, colourIn(colour)) }
