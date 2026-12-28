package app.omnileaf

import android.app.Activity
import android.graphics.Rect

/** Android 14 leaves a few pixels beside each half of a split screen. */
private const val FULL_SPAN = 0.9f

internal data class WindowSpan(
    val width: Int,
    val height: Int,
) {
    /** Split screen divides the display one way only, where a free window leaves room on every side. */
    fun isOneSideOf(display: WindowSpan): Boolean = width >= display.width * FULL_SPAN || height >= display.height * FULL_SPAN
}

private fun Rect.span() = WindowSpan(width(), height())

internal fun Activity.isInSplitScreen(): Boolean =
    isInMultiWindowMode &&
        windowManager.currentWindowMetrics.bounds
            .span()
            .isOneSideOf(windowManager.maximumWindowMetrics.bounds.span())
