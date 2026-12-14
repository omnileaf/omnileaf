package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import android.R.color as system

class ShellSurfaceTest {
    @Test
    fun `uses the same system surface roles as the page`() {
        val wallpaper = roleColours()[SchemeRole.SURFACE]

        val day = shellSurface(StartingTheme.DEVICE, false, wallpaper, { it }, { it })
        val night = shellSurface(StartingTheme.DEVICE, true, wallpaper, { it }, { it })

        assertEquals(system.system_surface_light, day)
        assertEquals(system.system_surface_dark, night)
    }

    @Test
    fun `keeps the chosen theme in Android 12 and 13's tonal palette`() {
        val wallpaper = paletteTones()[SchemeRole.SURFACE]

        val light = shellSurface(StartingTheme.LIGHT, true, wallpaper, { it }, { it })
        val dark = shellSurface(StartingTheme.DARK, false, wallpaper, { it }, { it })

        assertEquals(system.system_neutral1_10, light)
        assertEquals(system.system_neutral1_900, dark)
    }

    @Test
    fun `keeps Omnileaf's surface when its colours are chosen`() {
        val surface = shellSurface(StartingTheme.DEVICE, true, null, { error("no wallpaper lookup") }, { it })

        assertEquals(R.color.page_background_dark, surface)
    }

    @Test
    fun `falls back to Omnileaf and reads the wallpaper again when it becomes available`() {
        val wallpaper = roleColours()[SchemeRole.SURFACE]

        val unavailable = shellSurface(StartingTheme.LIGHT, false, wallpaper, { null }, { it })
        val available = shellSurface(StartingTheme.LIGHT, false, wallpaper, { it }, { it })

        assertEquals(R.color.page_background_light, unavailable)
        assertEquals(system.system_surface_light, available)
    }
}
