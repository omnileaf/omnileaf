package app.omnileaf

import android.app.Activity
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.annotation.ColorInt
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

@InvokeArg
class BarIcons(
    var areDark: Boolean = false,
    var statusAreDark: Boolean? = null,
)

@InvokeArg
class PageBackground {
    var red: Int = 0
    var green: Int = 0
    var blue: Int = 0

    @ColorInt
    fun color(): Int = Color.rgb(red, green, blue)
}

@InvokeArg
class WindowBackground {
    var shown: PageBackground = PageBackground()
    var remembered: StartingTheme = StartingTheme.DEVICE
    var shell: ShellAppearance? = null
}

@InvokeArg
class ShellAppearance {
    var theme: String = "light"
    var usesWallpaper: Boolean = false
    var isReader: Boolean = false
    var appliedWallpaper: AppliedWallpaper? = null

    internal fun theme(): SurfaceTheme = if (theme == "dark") SurfaceTheme.DARK else SurfaceTheme.LIGHT

    internal fun colours(): ShellColours = if (usesWallpaper) ShellColours.WALLPAPER else ShellColours.OMNILEAF

    internal fun page(): WindowPage = if (isReader) WindowPage.READER else WindowPage.SHELL

    internal fun colour(): ShellColour {
        if (colours() == ShellColours.OMNILEAF) return ShellColour.Omnileaf
        val applied = appliedWallpaper ?: return ShellColour.DeviceWallpaper
        return applied.rgb?.let { ShellColour.AppliedWallpaper(it) } ?: ShellColour.Omnileaf
    }
}

@InvokeArg
class AppliedWallpaper {
    var rgb: Int? = null
}

@TauriPlugin
class SystemBarsPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val remembered = RememberedTheme(activity.applicationContext)

    @Command
    fun rememberedTheme(invoke: Invoke) {
        invoke.resolve(rememberedThemeReply(remembered.stored()))
    }

    @Command
    fun showIcons(invoke: Invoke) {
        val icons = invoke.parseArgs(BarIcons::class.java)
        val shownActivity = PluginManager.activity as? MainActivity ?: return invoke.reject("no activity is showing the app")
        shownActivity.runOnUiThread {
            val statusAreDark = shownActivity.statusBarAppearance.forPage(icons.statusAreDark ?: icons.areDark)
            shownActivity.showBarIcons(icons, statusAreDark)
            invoke.resolve()
        }
    }

    @Command
    fun showBackground(invoke: Invoke) {
        val background = invoke.parseArgs(WindowBackground::class.java)
        val shownActivity = PluginManager.activity as? MainActivity ?: return invoke.reject("no activity is showing the app")
        val appearance = background.shell
        val colours = appearance?.colours() ?: remembered.colours()
        val saved = remembered.keep(background.remembered, colours)
        shownActivity.runOnUiThread {
            shownActivity.keepStartingTheme(background.remembered)
            val shown = background.shown.color()
            val shownTheme =
                if (shown == shownActivity.getColor(R.color.page_background_dark)) SurfaceTheme.DARK else SurfaceTheme.LIGHT
            val shownSurface = PageSurface(shown, shownTheme.fixedRecents)
            val surface = appearance?.page()?.choose(shownSurface) { shownActivity.shellSurface(appearance.theme(), appearance.colour()) }
            shownActivity.showPageBackground(surface ?: shownSurface)
            if (saved) invoke.resolve() else invoke.reject("could not keep the starting appearance")
        }
    }
}

fun ComponentActivity.showBarIcons(
    icons: BarIcons,
    statusAreDark: Boolean = icons.statusAreDark ?: icons.areDark,
) {
    enableEdgeToEdge(
        statusBarStyle = barStyle(statusAreDark),
        navigationBarStyle = barStyle(icons.areDark),
    )
}

private fun barStyle(areDark: Boolean): SystemBarStyle =
    if (areDark) SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT) else SystemBarStyle.dark(Color.TRANSPARENT)
