package app.omnileaf

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.ColorInt

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT

/** A plain view over the whole window, which leaves the page behind visible to the web view so that the page is not told it was left. */
internal class RecentsCover(
    private val activity: Activity,
) {
    private var shown: View? = null

    fun show(
        @ColorInt colour: Int,
    ) {
        val cover = shown ?: plainView().also(::addToWindow)
        cover.setBackgroundColor(colour)
    }

    fun hide() {
        shown?.let(decor::removeView)
        shown = null
    }

    private fun plainView(): View =
        View(activity).apply {
            id = R.id.recents_cover
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            keepTouches()
        }

    private fun addToWindow(cover: View) {
        decor.addView(cover, FrameLayout.LayoutParams(MATCH, MATCH))
        shown = cover
    }

    private val decor: ViewGroup
        get() = activity.window.decorView as ViewGroup
}

/** Android also makes a view that can be clicked one that can take the focus, which has to stay with the page. */
private fun View.keepTouches() {
    isClickable = true
    isFocusable = false
}
