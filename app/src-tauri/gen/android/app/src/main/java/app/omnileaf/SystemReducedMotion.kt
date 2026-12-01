package app.omnileaf

internal fun isMotionRemoved(animatorDurationScale: Float): Boolean = animatorDurationScale == 0f

internal class ReducedMotionChanges(
    private val read: () -> Float,
    private val tell: (Boolean) -> Unit,
) {
    private var told: Boolean? = null

    fun check() {
        val isRemoved = isMotionRemoved(read())
        if (isRemoved == told) return
        told = isRemoved
        tell(isRemoved)
    }
}
