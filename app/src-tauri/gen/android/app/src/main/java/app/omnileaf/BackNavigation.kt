package app.omnileaf

import android.webkit.WebView
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback

internal interface WebHistory {
    fun stepBack(onAnswered: (hasStepped: Boolean) -> Unit)
}

private const val STEP_BACK = "window.__omnileafStepBack?.() ?? false"

private const val SCREEN_MIDDLE = 0.5f

internal class WebViewHistory(
    private val webView: WebView,
) : WebHistory {
    /** Android's WebView keeps no entry for a `pushState`, so `goBack` there does nothing and the page is asked to step back itself. */
    override fun stepBack(onAnswered: (hasStepped: Boolean) -> Unit) {
        webView.evaluateJavascript(STEP_BACK) { answer -> onAnswered(answer.toBoolean()) }
    }
}

internal enum class SwipeSide(
    val id: String,
) {
    LEFT("left"),
    RIGHT("right"),
}

internal data class BackPosition(
    val progress: Float,
    val edge: SwipeSide,
    val touchY: Float,
)

internal sealed interface BackGesture {
    data class Started(
        val at: BackPosition,
    ) : BackGesture

    data class Moved(
        val at: BackPosition,
    ) : BackGesture

    data object Cancelled : BackGesture
}

internal fun interface BackGestures {
    fun report(gesture: BackGesture)
}

/** Android reports NaN as the touch of a back that comes from a button instead of a swipe. */
private fun BackEventCompat.touchShareOf(heightPx: Float): Float? {
    val fingerY = touchY.takeUnless(Float::isNaN) ?: return null
    return heightPx.takeIf { it > 0f }?.let { fingerY / it }
}

internal class BackNavigation(
    private val history: WebHistory,
    private val screenHeightPx: () -> Float,
    private val leaveTheApp: () -> Unit = {},
) : OnBackPressedCallback(false) {
    private var gestures: BackGestures? = null
    private var canGoBack = false
    private var isCovered = false

    /** Android plays its back-to-home preview only while no enabled callback would take the gesture. */
    fun followHistory(canGoBack: Boolean) {
        this.canGoBack = canGoBack
        takeBackWhenItCan()
    }

    fun followCover(isCovered: Boolean) {
        this.isCovered = isCovered
        takeBackWhenItCan()
    }

    private fun takeBackWhenItCan() {
        isEnabled = canGoBack && !isCovered
    }

    fun watch(gestures: BackGestures) {
        this.gestures = gestures
    }

    override fun handleOnBackStarted(backEvent: BackEventCompat) {
        gestures?.report(BackGesture.Started(positionOf(backEvent)))
    }

    override fun handleOnBackProgressed(backEvent: BackEventCompat) {
        gestures?.report(BackGesture.Moved(positionOf(backEvent)))
    }

    private fun positionOf(backEvent: BackEventCompat): BackPosition =
        BackPosition(
            progress = backEvent.progress,
            edge = if (backEvent.swipeEdge == BackEventCompat.EDGE_RIGHT) SwipeSide.RIGHT else SwipeSide.LEFT,
            touchY = backEvent.touchShareOf(screenHeightPx()) ?: SCREEN_MIDDLE,
        )

    override fun handleOnBackCancelled() {
        gestures?.report(BackGesture.Cancelled)
    }

    override fun handleOnBackPressed() {
        history.stepBack { hasStepped ->
            if (!hasStepped) {
                leaveTheApp()
            }
        }
    }
}
