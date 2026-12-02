package app.omnileaf

internal class FontScaleChanges(
    tell: (Int) -> Unit,
) {
    private val changes = DistinctChanges(tell)

    fun follow(fontScale: Float) {
        changes.follow(textZoomFor(fontScale))
    }
}
