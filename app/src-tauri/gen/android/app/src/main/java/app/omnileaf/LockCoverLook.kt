package app.omnileaf

internal data class TextLook(
    val sizeSp: Float,
    val lineHeightSp: Float,
    val weight: Int,
    val trackingSp: Float,
) {
    val letterSpacingEm: Float
        get() = trackingSp / sizeSp
}

internal object LockCoverLook {
    const val ICON_DP = 72f
    const val ICON_CORNER_DP = 16f
    const val ICON_TO_TITLE_DP = 20f
    const val TITLE_TO_BODY_DP = 12f
    const val BODY_TO_BUTTON_DP = 24f
    const val SIDE_PADDING_DP = 32f
    const val BODY_MAX_WIDTH_DP = 320f
    const val BUTTON_HEIGHT_DP = 56f
    const val BUTTON_CORNER_DP = 28f
    const val BUTTON_SIDE_PADDING_DP = 24f
    const val BUTTON_ICON_DP = 24f
    const val BUTTON_ICON_GAP_DP = 8f

    val title = TextLook(sizeSp = 22f, lineHeightSp = 28f, weight = 700, trackingSp = 0.5f)
    val body = TextLook(sizeSp = 16f, lineHeightSp = 24f, weight = 400, trackingSp = 0.5f)
    val unlockLabel = TextLook(sizeSp = 16f, lineHeightSp = 24f, weight = 500, trackingSp = 0.15f)
}
