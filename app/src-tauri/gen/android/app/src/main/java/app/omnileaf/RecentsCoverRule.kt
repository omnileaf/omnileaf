package app.omnileaf

/** Android 13 and later say when the app leaves the front, and Android 12 only that recent apps was asked for. */
internal class RecentsCoverRule {
    private var isInFront = false
    private var hasFocus = false
    private var isAskingForPermission = false
    private var isRecentsAskedFor = false
    private var isRecentsOpening = false

    fun cameToTheFront() {
        isInFront = true
        hasFocus = true
        isAskingForPermission = false
        isRecentsAskedFor = false
    }

    fun leftTheFront() {
        isInFront = false
    }

    fun lostFocus() {
        hasFocus = false
    }

    fun askedForPermission() {
        isAskingForPermission = true
    }

    fun permissionAnswered() {
        isAskingForPermission = false
    }

    fun recentsAskedFor() {
        isRecentsAskedFor = true
        isRecentsOpening = true
    }

    /** A swipe let go of early asks for recent apps, opens nothing and never says so. */
    fun recentsWaitEnded() {
        isRecentsOpening = false
    }

    fun hidesPage(
        isLockOn: Boolean,
        isBesideAnotherApp: Boolean,
    ): Boolean {
        val isInRecents = isRecentsAskedFor && (isRecentsOpening || !hasFocus)
        val isBehindSomething = !isInFront && !isAskingForPermission
        return isLockOn && !isBesideAnotherApp && (isInRecents || isBehindSomething)
    }
}
