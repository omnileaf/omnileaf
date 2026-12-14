package app.omnileaf

import android.annotation.SuppressLint
import android.content.Context
import app.tauri.plugin.JSObject
import org.json.JSONObject

private const val PREFERENCES = "starting_theme"
private const val THEME_KEY = "theme"
private const val WALLPAPER_KEY = "uses_wallpaper"

internal fun storedStartingTheme(stored: String?): StartingTheme? = StartingTheme.entries.find { it.name == stored }

internal fun rememberedThemeReply(theme: StartingTheme?): JSObject = JSObject().put("theme", theme?.name ?: JSONObject.NULL)

class RememberedTheme(
    context: Context,
) {
    private val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    fun stored(): StartingTheme? = storedStartingTheme(preferences.getString(THEME_KEY, null))

    fun theme(): StartingTheme = stored() ?: StartingTheme.DEVICE

    internal fun colours(): ShellColours =
        if (preferences.getBoolean(WALLPAPER_KEY, false)) ShellColours.WALLPAPER else ShellColours.OMNILEAF

    // SharedPreferences.edit from KTX discards the result of the synchronous commit.
    @SuppressLint("UseKtx")
    internal fun keep(
        theme: StartingTheme,
        colours: ShellColours,
    ): Boolean =
        preferences
            .edit()
            .putString(THEME_KEY, theme.name)
            .putBoolean(WALLPAPER_KEY, colours == ShellColours.WALLPAPER)
            .commit()
}
