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
    private var shown: Shown? = null

    fun show(
        @ColorInt colour: Int,
    ) {
        if (shown != null) return
        val plain =
            View(activity).apply {
                id = R.id.recents_cover
                setBackgroundColor(colour)
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
        val page: View = activity.findViewById(android.R.id.content)
        shown = Shown(plain, page, page.importantForAccessibility)
        page.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        decor.addView(plain, FrameLayout.LayoutParams(MATCH, MATCH))
    }

    fun hide() {
        val cover = shown ?: return
        decor.removeView(cover.plain)
        cover.page.importantForAccessibility = cover.pageAccessibility
        shown = null
    }

    private val decor: ViewGroup
        get() = activity.window.decorView as ViewGroup

    private class Shown(
        val plain: View,
        val page: View,
        val pageAccessibility: Int,
    )
}
