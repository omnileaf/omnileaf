package app.omnileaf

import android.app.Activity
import android.content.res.Resources
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class WallpaperColoursPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    @Command
    fun read(invoke: Invoke) {
        val resources = wallpaperResources()
        try {
            invoke.resolve(JSObject().put("colours", wallpaperScheme(resources, activity::getColor).toJson()))
        } catch (error: Resources.NotFoundException) {
            invoke.reject("Android's wallpaper colours are unavailable", error)
        }
    }
}

private fun WallpaperScheme.toJson(): JSObject =
    JSObject()
        .put("light", rolesJson { it.light })
        .put("dark", rolesJson { it.dark })

private fun WallpaperScheme.rolesJson(colourIn: (ThemedColour) -> Int): JSObject =
    roles.entries.fold(JSObject()) { json, (role, colour) -> json.put(role.id, colourIn(colour)) }
