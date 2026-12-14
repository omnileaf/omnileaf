package app.omnileaf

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
    fun `uses the palette the page applied and restores it on leaving the reader`() {
        val wallpaper = ShellSurface(SurfaceTheme.LIGHT, ShellColour.AppliedWallpaper(0xf9f9fe))
        val reader = PageSurface(0xff0b0f0c.toInt(), R.style.Recents_Omnileaf_Dark)

        val inReader = WindowPage.READER.choose(reader) { error("the reader keeps its own surface") }
        val afterExit =
            WindowPage.SHELL.choose(reader) {
                wallpaper.resolve({ it }) { error("the WebView already resolved the wallpaper") }
            }

        assertEquals(reader, inReader)
        assertEquals(PageSurface(0xfff9f9fe.toInt(), R.style.Recents_Wallpaper_Light), afterExit)
    }
}

private fun opaque(resource: Int): Int = 0xff000000.toInt() or (resource and 0xffffff)
