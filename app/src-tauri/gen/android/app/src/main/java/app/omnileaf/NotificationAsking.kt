package app.omnileaf

internal enum class NotificationPermission {
    ALLOWED,
    REFUSED_ONCE,

    /** Android gives no rationale both before any refusal, so after a backed-out first prompt, and once it has stopped asking. */
    NOT_ALLOWED,
}

/** Remembers a refusal for every feature that shows notifications, since Android asks once for them all. */
internal class NotificationAsking(
    private val state: UpdateState,
) {
    val hasRefused: Boolean get() = state.hasRefusedNotices

    /** Keeps what [permission] tells of an earlier answer, before Android's prompt opens and after it closes. */
    fun learn(permission: NotificationPermission?) {
        if (permission == NotificationPermission.REFUSED_ONCE) state.rememberNoticesRefused()
    }

    fun access(
        canShow: Boolean,
        permission: NotificationPermission?,
    ): NotificationAccess = notificationAccess(canShow, permission, hasRefused)
}
