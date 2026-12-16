package app.omnileaf

import android.content.Context
import android.content.res.Configuration
import androidx.annotation.ColorInt
import androidx.annotation.ColorRes
import androidx.annotation.StyleRes
import org.json.JSONObject

internal enum class WindowPage {
    SHELL,
    READER,
    ;

    fun choose(
        reader: PageSurface,
        shell: () -> PageSurface,
    ): PageSurface =
        when (this) {
            SHELL -> shell()
            READER -> reader
        }
}

internal enum class ShellColours {
    OMNILEAF,
    WALLPAPER,
    ;

    fun unresolved(): ShellColour =
        when (this) {
            OMNILEAF -> ShellColour.Omnileaf
            WALLPAPER -> ShellColour.DeviceWallpaper
        }
}

internal sealed interface ShellColour {
    data object Omnileaf : ShellColour

    data object DeviceWallpaper : ShellColour

    data object WallpaperFallback : ShellColour

    data class AppliedWallpaper(
        val rgb: Int,
    ) : ShellColour

    fun preference(): ShellColours =
        when (this) {
            Omnileaf -> ShellColours.OMNILEAF
            DeviceWallpaper, WallpaperFallback, is AppliedWallpaper -> ShellColours.WALLPAPER
        }
}

internal enum class SurfaceTheme(
    @param:ColorRes val fixedBackground: Int,
    @param:StyleRes val fixedRecents: Int,
    @param:StyleRes val wallpaperRecents: Int,
) {
    LIGHT(R.color.page_background_light, R.style.Recents_Omnileaf_Light, R.style.Recents_Wallpaper_Light),
    DARK(R.color.page_background_dark, R.style.Recents_Omnileaf_Dark, R.style.Recents_Wallpaper_Dark),
    ;

    fun shade(colour: ThemedColour): Int =
        when (this) {
            LIGHT -> colour.light
            DARK -> colour.dark
        }
}

internal data class PageSurface(
    @param:ColorInt val colour: Int,
    @param:StyleRes val recentsStyle: Int,
)

internal data class ShellAppearance(
    val theme: SurfaceTheme,
    val colour: ShellColour,
    val page: WindowPage,
) {
    fun surface(
        shown: PageSurface,
        resolve: (ShellSurface) -> PageSurface,
    ): PageSurface = page.choose(shown) { resolve(ShellSurface(theme, colour)) }
}

internal fun decodeShellAppearance(value: JSONObject): ShellAppearance {
    val theme =
        when (value.getString("theme")) {
            "light" -> SurfaceTheme.LIGHT
            "dark" -> SurfaceTheme.DARK
            else -> throw IllegalArgumentException("invalid Android shell theme")
        }
    val colour = decodeShellColour(value.getJSONObject("colours"))
    val page =
        when (value.getJSONObject("page").getString("kind")) {
            "shell" -> WindowPage.SHELL
            "reader" -> WindowPage.READER
            else -> throw IllegalArgumentException("invalid Android page appearance")
        }
    return ShellAppearance(theme, colour, page)
}

private fun decodeShellColour(value: JSONObject): ShellColour =
    when (value.getString("kind")) {
        "omnileaf" -> ShellColour.Omnileaf
        "wallpaperFallback" -> ShellColour.WallpaperFallback
        "wallpaper" -> ShellColour.AppliedWallpaper(value.getInt("rgb"))
        else -> throw IllegalArgumentException("invalid Android shell colours")
    }

internal data class ShellSurface(
    val theme: SurfaceTheme,
    val colours: ShellColour,
) {
    fun resolve(
        fixedColour: (Int) -> Int,
        wallpaper: () -> WallpaperScheme?,
    ): PageSurface {
        val wallpaperRgb =
            when (colours) {
                ShellColour.Omnileaf, ShellColour.WallpaperFallback -> null
                ShellColour.DeviceWallpaper -> wallpaper()?.roles?.get(SchemeRole.SURFACE)?.let(theme::shade)
                is ShellColour.AppliedWallpaper -> colours.rgb
            }
        return if (wallpaperRgb == null) {
            PageSurface(fixedColour(theme.fixedBackground), theme.fixedRecents)
        } else {
            PageSurface(OPAQUE or wallpaperRgb, theme.wallpaperRecents)
        }
    }
}

private const val OPAQUE = -0x1000000

internal fun Context.surfaceTheme(theme: StartingTheme): SurfaceTheme =
    when (theme) {
        StartingTheme.DEVICE -> {
            val nightMode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            if (nightMode == Configuration.UI_MODE_NIGHT_YES) SurfaceTheme.DARK else SurfaceTheme.LIGHT
        }

        StartingTheme.LIGHT -> {
            SurfaceTheme.LIGHT
        }

        StartingTheme.DARK -> {
            SurfaceTheme.DARK
        }
    }

internal fun Context.shellSurface(
    theme: SurfaceTheme,
    colours: ShellColour,
): PageSurface = ShellSurface(theme, colours).resolve(::getColor, ::readWallpaperScheme)
