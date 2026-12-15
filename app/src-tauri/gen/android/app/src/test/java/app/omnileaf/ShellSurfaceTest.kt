package app.omnileaf

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import android.R.color as system

class ShellSurfaceTest {
    @Test
    fun `uses the same system surface roles as the page`() {
        val wallpaper = wallpaperScheme(roleColours()) { it }

        val day = ShellSurface(SurfaceTheme.LIGHT, ShellColour.DeviceWallpaper).resolve({ it }) { wallpaper }
        val night = ShellSurface(SurfaceTheme.DARK, ShellColour.DeviceWallpaper).resolve({ it }) { wallpaper }

        assertEquals(opaque(system.system_surface_light), day.colour)
        assertEquals(opaque(system.system_surface_dark), night.colour)
    }

    @Test
    fun `uses Android 12 and 13's tonal palette and picks the matching recents overlay`() {
        val wallpaper = wallpaperScheme(paletteTones()) { it }

        val light = ShellSurface(SurfaceTheme.LIGHT, ShellColour.DeviceWallpaper).resolve({ it }) { wallpaper }
        val dark = ShellSurface(SurfaceTheme.DARK, ShellColour.DeviceWallpaper).resolve({ it }) { wallpaper }

        assertEquals(PageSurface(opaque(system.system_neutral1_10), R.style.Recents_Wallpaper_Light), light)
        assertEquals(PageSurface(opaque(system.system_neutral1_900), R.style.Recents_Wallpaper_Dark), dark)
    }

    @Test
    fun `keeps Omnileaf's surface when its colours are chosen`() {
        val appearance = ShellSurface(SurfaceTheme.DARK, ShellColour.Omnileaf)

        val surface = appearance.resolve({ it }) { error("no wallpaper lookup") }

        assertEquals(PageSurface(R.color.page_background_dark, R.style.Recents_Omnileaf_Dark), surface)
    }

    @Test
    fun `falls back if a role besides surface is missing and retries the full palette`() {
        val resources = roleColours()
        val unavailable = wallpaperScheme(resources) { if (it == system.system_primary_light) null else it }
        val available = wallpaperScheme(resources) { it }
        val appearance = ShellSurface(SurfaceTheme.LIGHT, ShellColour.DeviceWallpaper)

        val fallback = appearance.resolve({ it }) { unavailable }
        val recovered = appearance.resolve({ it }) { available }

        assertNull(unavailable)
        assertEquals(PageSurface(R.color.page_background_light, R.style.Recents_Omnileaf_Light), fallback)
        assertEquals(opaque(system.system_surface_light), recovered.colour)
    }

    @Test
    fun `decodes the wallpaper shell and its protected reader surface through entry and exit`() {
        val shown = PageSurface(0xfff7faf5.toInt(), R.style.Recents_Omnileaf_Light)
        val reader = PageSurface(0xff0b0f0c.toInt(), R.style.Recents_Omnileaf_Dark)
        val wallpaper = PageSurface(0xfff9f9fe.toInt(), R.style.Recents_Wallpaper_Light)
        val resolve = { appearance: ShellSurface ->
            appearance.resolve({ it }) { error("the WebView already resolved the wallpaper") }
        }

        val beforeEntry = decodedPage("shell").surface(shown, resolve)
        val inReader = decodedPage("reader").surface(reader, resolve)
        val afterExit = decodedPage("shell").surface(shown, resolve)

        assertEquals(wallpaper, beforeEntry)
        assertEquals(reader, inReader)
        assertEquals(wallpaper, afterExit)
        assertEquals(RecentsProtection.SECURE_WINDOW, RecentsProtection.of(true, 31))
    }
}

private fun decodedPage(page: String): ShellAppearance =
    decodeShellAppearance(
        JSONObject("""{"theme":"light","colours":{"kind":"wallpaper","rgb":16382462},"page":{"kind":"$page"}}"""),
    )

private fun opaque(resource: Int): Int = 0xff000000.toInt() or (resource and 0xffffff)
