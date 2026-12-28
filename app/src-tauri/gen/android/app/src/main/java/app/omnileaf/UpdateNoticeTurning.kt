package app.omnileaf

internal enum class UpdateNoticeTurning(
    val id: String,
) {
    TURNED_ON("turnedOn"),
    REFUSED("refused"),
    BLOCKED("blocked"),
}

internal fun turningAfterAsking(
    answer: NotificationPermission,
    canShow: Boolean,
    hasRefused: Boolean,
): UpdateNoticeTurning =
    when (answer) {
        NotificationPermission.ALLOWED -> turningWithoutAsking(canShow)
        NotificationPermission.REFUSED_ONCE -> UpdateNoticeTurning.REFUSED
        NotificationPermission.NOT_ALLOWED -> if (hasRefused) UpdateNoticeTurning.BLOCKED else UpdateNoticeTurning.REFUSED
    }

internal fun turningWithoutAsking(canShow: Boolean): UpdateNoticeTurning =
    if (canShow) UpdateNoticeTurning.TURNED_ON else UpdateNoticeTurning.BLOCKED
