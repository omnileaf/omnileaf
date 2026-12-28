package app.omnileaf

import android.webkit.WebView
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import java.time.Instant

internal interface WebHistory {
    fun now(): Instant

    fun stepBack(onAnswered: (hasStepped: Boolean) -> Unit)

    /** Answers null, and has the page step nowhere, while it has yet to hear of the touch or when it gets to it only after [answerBy]. */
    fun stepBackAfterTouch(
        touchedAt: Instant,
        answerBy: Instant,
        onAnswered: (hasStepped: Boolean?) -> Unit,
    )

    /** Answers null while the page takes no Back and has yet to hear of the touch. */
    fun takesBackAfterTouch(
        touchedAt: Instant,
        onAnswered: (takesBack: Boolean?) -> Unit,
    )
}

private const val STEP_BACK = "(window.__omnileafStepBack?.() ?? false)"
private const val TAKES_BACK = "(window.__omnileafTakesBack?.() ?? false)"

private fun orUnheard(touchedAt: Instant): String =
    "((window.__omnileafHasHeardTouch?.(${touchedAt.toEpochMilli()}) ?? true) ? false : null)"

private const val SCREEN_MIDDLE = 0.5f

internal class WebViewHistory(
    private val webView: WebView,
) : WebHistory {
    override fun now(): Instant = Instant.now()

    /** Android's WebView keeps no entry for a `pushState`, so `goBack` there does nothing and the page is asked to step back itself. */
    override fun stepBack(onAnswered: (hasStepped: Boolean) -> Unit) {
        webView.evaluateJavascript(STEP_BACK) { answer -> onAnswered(answer.toBoolean()) }
    }

    override fun stepBackAfterTouch(
        touchedAt: Instant,
        answerBy: Instant,
        onAnswered: (hasStepped: Boolean?) -> Unit,
    ) {
        ask("Date.now() < ${answerBy.toEpochMilli()} ? $STEP_BACK || ${orUnheard(touchedAt)} : null", onAnswered)
    }

    override fun takesBackAfterTouch(
        touchedAt: Instant,
        onAnswered: (takesBack: Boolean?) -> Unit,
    ) {
        ask("$TAKES_BACK || ${orUnheard(touchedAt)}", onAnswered)
    }

    private fun ask(
        question: String,
        onAnswered: (Boolean?) -> Unit,
    ) {
        webView.evaluateJavascript(question) { answer -> onAnswered(answer.toBooleanStrictOrNull()) }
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

private fun BackEventCompat.positionOn(screenHeightPx: Float): BackPosition =
    BackPosition(
        progress = progress,
        edge = if (swipeEdge == BackEventCompat.EDGE_RIGHT) SwipeSide.RIGHT else SwipeSide.LEFT,
        touchY = touchShareOf(screenHeightPx) ?: SCREEN_MIDDLE,
    )

/** Asks the page about a Back while it may have somewhere to go back to, and shows it only a swipe that begins once it surely has. */
internal class BackNavigation(
    private val history: WebHistory,
    private val screenHeightPx: () -> Float,
    watchdog: Watchdog,
    private val handBackToAndroid: () -> Unit = {},
) : OnBackPressedCallback(false) {
    private var gestures: BackGestures? = null
    private var canGoBack = false
    private var isCovered = false
    private var swipeWatcher: BackGestures? = null
    private val recentTap =
        RecentTap(
            history,
            watchdog,
            object : TapOutcomes {
                override val canGoBack
                    get() = this@BackNavigation.canGoBack

                override fun hasSettled(takesBack: Boolean) = followHistory(takesBack)

                override fun leave() = leaveTheApp()
            },
        )

    /** Android plays its back-to-home preview only while no enabled callback would take the gesture. */
    fun followHistory(canGoBack: Boolean) {
        this.canGoBack = canGoBack
        takeBackWhenItCan()
    }

    fun followCover(isCovered: Boolean) {
        this.isCovered = isCovered
        if (isCovered) recentTap.forgetBack()
        takeBackWhenItCan()
    }

    fun tapped(touchedAt: Instant) {
        recentTap.made(touchedAt)
        takeBackWhenItCan()
    }

    private fun takeBackWhenItCan() {
        isEnabled = (canGoBack || recentTap.isUnsettled) && !isCovered
    }

    fun watch(gestures: BackGestures) {
        this.gestures = gestures
    }

    override fun handleOnBackStarted(backEvent: BackEventCompat) {
        recentTap.isSwiping = true
        swipeWatcher = gestures.takeIf { canGoBack }
        swipeWatcher?.report(BackGesture.Started(backEvent.positionOn(screenHeightPx())))
    }

    override fun handleOnBackProgressed(backEvent: BackEventCompat) {
        swipeWatcher?.report(BackGesture.Moved(backEvent.positionOn(screenHeightPx())))
    }

    override fun handleOnBackCancelled() {
        swipeWatcher?.report(BackGesture.Cancelled)
        recentTap.isSwiping = false
    }

    override fun handleOnBackPressed() {
        if (recentTap.isUnsettled) {
            recentTap.pressBack()
        } else {
            history.stepBack { hasStepped -> if (!hasStepped) leaveTheApp() }
        }
        recentTap.isSwiping = false
    }

    private fun leaveTheApp() {
        recentTap.forget()
        followHistory(canGoBack = false)
        handBackToAndroid()
    }
}
