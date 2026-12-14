package app.omnileaf

internal class StatusBarAppearance(
    private val current: () -> Boolean,
    private val draw: (Boolean) -> Unit,
) {
    private data class Cover(
        val iconsAreDark: Boolean,
        val pageIconsAreDark: Boolean,
    )

    private var cover: Cover? = null

    fun showCover(coverIconsAreDark: Boolean?) {
        val previous = cover
        if (coverIconsAreDark == null) {
            cover = null
            previous?.let { draw(it.pageIconsAreDark) }
        } else {
            cover = Cover(coverIconsAreDark, previous?.pageIconsAreDark ?: current())
            draw(coverIconsAreDark)
        }
    }

    fun forPage(pageIconsAreDark: Boolean): Boolean {
        val shown = cover ?: return pageIconsAreDark
        cover = shown.copy(pageIconsAreDark = pageIconsAreDark)
        return shown.iconsAreDark
    }
}
