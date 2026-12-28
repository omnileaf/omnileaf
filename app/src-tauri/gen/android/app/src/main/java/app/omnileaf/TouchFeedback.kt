package app.omnileaf

import android.content.res.Configuration
import android.webkit.WebView
import androidx.core.view.HapticFeedbackConstantsCompat
import androidx.core.view.ViewCompat

/** Chromium vibrates for every held link, even one that does nothing, so the page's own vibrations are off. */
internal class TouchFeedback(
    private val webView: WebView,
    private val isInUse: () -> Boolean,
) {
    init {
        webView.isHapticFeedbackEnabled = false
    }

    fun play(feedback: Int) {
        if (isInUse() && isPhone(webView.resources.configuration.smallestScreenWidthDp)) {
            ViewCompat.performHapticFeedback(webView, feedback, HapticFeedbackConstantsCompat.FLAG_IGNORE_VIEW_SETTING)
        }
    }
}

internal fun isPhone(smallestWidthDp: Int): Boolean =
    smallestWidthDp != Configuration.SMALLEST_SCREEN_WIDTH_DP_UNDEFINED && smallestWidthDp < TABLET_SMALLEST_WIDTH_DP
