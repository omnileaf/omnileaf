package app.omnileaf

internal class FontScaleChanges(
    tell: (Double) -> Unit,
) {
    private val changes = DistinctChanges(tell)

    fun follow(fontScale: Float) {
        changes.follow(zoomedTextScale(fontScale))
    }
}
