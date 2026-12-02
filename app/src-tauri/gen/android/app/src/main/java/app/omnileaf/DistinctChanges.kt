package app.omnileaf

internal class DistinctChanges<T : Any>(
    private val tell: (T) -> Unit,
) {
    private var told: T? = null

    fun follow(value: T) {
        if (value == told) return
        told = value
        tell(value)
    }
}
