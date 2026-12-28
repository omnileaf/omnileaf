package app.omnileaf

/** Android 13 and later say when the app leaves the front, and Android 12 only that recent apps was asked for. */
internal class RecentsCoverRule {
    private var isInFront = false
    private var hasFocus = false
    private var isAskingForPermission = false
    private var isRecentsAskedFor = false
    private var isRecentsOpening = false
    private var hasLostFocusToRecents = false

    fun cameToTheFront() {
        isInFront = true
        isAskingForPermission = false
        isRecentsAskedFor = false
    }

    fun leftTheFront() {
        isInFront = false
    }

    /** A closing notification shade hands the app the focus for a moment before recent apps takes it. */
    fun gainedFocus() {
        hasFocus = true
        if (hasLostFocusToRecents) isRecentsAskedFor = false
    }

    /** Only the window in use keeps the focus, so the app is in front even if Android never said so. */
    fun keptFocus() {
        isInFront = true
    }

    fun lostFocus() {
        hasFocus = false
        hasLostFocusToRecents = isRecentsAskedFor
    }

    fun askedForPermission() {
        isAskingForPermission = true
    }

    fun permissionAnswered() {
        isAskingForPermission = false
    }

    /** Android 12 asks twice for one press of the button, and the app may lose the focus in between. */
    fun recentsAskedFor() {
        if (!isRecentsOpening) hasLostFocusToRecents = false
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
