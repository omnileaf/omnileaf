package app.omnileaf

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import androidx.annotation.ColorInt

@ColorInt
internal fun Context.shellSurface(
    theme: StartingTheme,
    usesWallpaper: Boolean,
): Int {
    val deviceIsDark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val wallpaper = if (usesWallpaper) wallpaperResources()[SchemeRole.SURFACE] else null
    return shellSurface(theme, deviceIsDark, wallpaper, ::readWallpaperColour, ::getColor)
}

@ColorInt
private fun Context.readWallpaperColour(resource: Int): Int? =
    try {
        getColor(resource)
    } catch (_: Resources.NotFoundException) {
        null
    }

@ColorInt
internal fun shellSurface(
    theme: StartingTheme,
    deviceIsDark: Boolean,
    wallpaper: ThemedColour?,
    wallpaperColour: (Int) -> Int?,
    fixedColour: (Int) -> Int,
): Int {
    val isDark = theme == StartingTheme.DARK || (theme == StartingTheme.DEVICE && deviceIsDark)
    val fixedTheme = if (isDark) StartingTheme.DARK else StartingTheme.LIGHT
    val fromWallpaper = wallpaper?.let { wallpaperColour(if (isDark) it.dark else it.light) }
    return fromWallpaper ?: fixedColour(fixedTheme.pageBackground())
}
