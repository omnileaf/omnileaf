package app.omnileaf

import androidx.annotation.ColorInt

/** The colour behind the page, and the theme the app was in when the page chose it. */
internal data class PageBackdrop(
    @param:ColorInt val colour: Int,
    val theme: SurfaceTheme,
) {
    /** A page follows the phone into another theme only once it is in front again. */
    @ColorInt
    fun coverColour(
        current: SurfaceTheme,
        shell: () -> Int,
    ): Int = if (current == theme) colour else shell()
}
