package app.omnileaf

internal fun isMotionRemoved(animatorDurationScale: Float): Boolean = animatorDurationScale == 0f

internal class ReducedMotionChanges(
    private val read: () -> Float,
    tell: (Boolean) -> Unit,
) {
    private val changes = DistinctChanges(tell)

    fun check() {
        changes.follow(isMotionRemoved(read()))
    }
}
