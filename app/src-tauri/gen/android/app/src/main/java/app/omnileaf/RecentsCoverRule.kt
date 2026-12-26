package app.omnileaf

/** Recent apps opened from the app shows its live window, and says only that it left the front, or nothing to a screen made behind it. */
internal class RecentsCoverRule {
    private var isInFront = false
    private var isAskingForPermission = false

    fun cameToTheFront() {
        isInFront = true
        isAskingForPermission = false
    }

    fun leftTheFront() {
        isInFront = false
    }

    fun askedForPermission() {
        isAskingForPermission = true
    }

    fun permissionAnswered() {
        isAskingForPermission = false
    }

    fun hidesPage(
        isLockOn: Boolean,
        isBesideAnotherApp: Boolean,
    ): Boolean = isLockOn && !isInFront && !isBesideAnotherApp && !isAskingForPermission
}
