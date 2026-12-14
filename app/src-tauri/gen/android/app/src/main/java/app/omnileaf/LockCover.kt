package app.omnileaf

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.LayerDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.annotation.AttrRes
import androidx.annotation.DrawableRes
import androidx.appcompat.view.ContextThemeWrapper
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.button.MaterialButton
import com.google.android.material.color.MaterialColors
import kotlin.math.roundToInt

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

internal const val SCROLLER_ACCESSIBILITY = View.IMPORTANT_FOR_ACCESSIBILITY_YES
internal const val IS_SCROLLER_KEY_FOCUSABLE = false
internal const val IS_COVER_FOCUS_HIGHLIGHTED = false

internal class LockCover(
    private val activity: Activity,
    private val onUnlock: () -> Unit,
    private val onStatusBarChanged: (Boolean?) -> Unit,
) {
    private var shown: Shown? = null
        set(value) {
            field = value
            onStatusBarChanged(value?.statusIconsAreDark)
        }

    val isShown: Boolean
        get() = shown != null

    fun show(words: LockWords) {
        if (isShown) return
        val cover = coverWith(words, Behind(activity.findViewById(android.R.id.content)))
        decor.addView(cover.root, FrameLayout.LayoutParams(MATCH, MATCH))
        cover.behind.shutOut()
        cover.root.requestFocus()
        WindowCompat.getInsetsController(activity.window, cover.root).hide(WindowInsetsCompat.Type.ime())
        shown = cover
    }

    fun redraw(words: LockWords) {
        val cover = shown ?: return
        decor.removeView(cover.root)
        val redrawn = coverWith(words, cover.behind)
        decor.addView(redrawn.root, FrameLayout.LayoutParams(MATCH, MATCH))
        redrawn.root.requestFocus()
        shown = redrawn
    }

    fun hide() {
        val cover = shown ?: return
        decor.removeView(cover.root)
        cover.behind.letBackIn()
        shown = null
    }

    private val decor: ViewGroup
        get() = activity.window.decorView as ViewGroup

    private fun coverWith(
        words: LockWords,
        behind: Behind,
    ): Shown {
        val theme = RememberedTheme(activity).theme()
        val themed = ContextThemeWrapper(activity, theme.style())
        val title = text(themed, words.title, LockCoverLook.title, com.google.android.material.R.attr.colorOnSurface)
        val body =
            text(themed, words.body, LockCoverLook.body, com.google.android.material.R.attr.colorOnSurfaceVariant).apply {
                maxWidth = themed.px(LockCoverLook.BODY_MAX_WIDTH_DP)
            }
        val iconSize = themed.px(LockCoverLook.ICON_DP)
        val column =
            LinearLayout(themed).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                addView(appIcon(themed), LinearLayout.LayoutParams(iconSize, iconSize))
                addView(title, spaced(themed.px(LockCoverLook.ICON_TO_TITLE_DP)))
                addView(body, spaced(themed.px(LockCoverLook.TITLE_TO_BODY_DP)))
                addView(unlockButton(themed, words), spaced(themed.px(LockCoverLook.BODY_TO_BUTTON_DP)))
            }
        val scroller =
            ScrollView(themed).apply {
                isFillViewport = true
                isFocusable = IS_SCROLLER_KEY_FOCUSABLE
                importantForAccessibility = SCROLLER_ACCESSIBILITY
                defaultFocusHighlightEnabled = IS_COVER_FOCUS_HIGHLIGHTED
                addView(column, FrameLayout.LayoutParams(MATCH, WRAP))
            }
        val background = activity.getColor(theme.pageBackground())
        val root =
            FrameLayout(themed).apply {
                setBackgroundColor(background)
                isClickable = true
                isFocusable = true
                isFocusableInTouchMode = true
                defaultFocusHighlightEnabled = IS_COVER_FOCUS_HIGHLIGHTED
                addView(scroller, FrameLayout.LayoutParams(MATCH, MATCH))
            }
        keepClearOfSystemAreas(root, column)
        val statusIconsAreDark =
            ColorUtils.calculateContrast(Color.BLACK, background) >= ColorUtils.calculateContrast(Color.WHITE, background)
        return Shown(root, behind, statusIconsAreDark)
    }

    private fun keepClearOfSystemAreas(
        root: View,
        column: View,
    ) {
        val side = column.context.px(LockCoverLook.SIDE_PADDING_DP)
        val pad = { areas: Insets -> column.setPadding(side + areas.left, areas.top, side + areas.right, areas.bottom) }
        pad(ViewCompat.getRootWindowInsets(decor)?.getInsets(SYSTEM_AREAS) ?: Insets.NONE)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            pad(insets.getInsets(SYSTEM_AREAS))
            insets
        }
    }

    /** An adaptive icon's layers are 108 dp, and a launcher shows their middle 72 dp through a mask of its own shape. */
    private fun appIcon(themed: Context): ImageView =
        ImageView(themed).apply {
            setImageDrawable(themed.appIconLayers())
            scaleType = ImageView.ScaleType.CENTER
            outlineProvider = RoundedTile(themed.px(LockCoverLook.ICON_CORNER_DP).toFloat())
            clipToOutline = true
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }

    private fun unlockButton(
        themed: Context,
        words: LockWords,
    ): MaterialButton =
        MaterialButton(themed).apply {
            text = words.unlock
            setIconResource(R.drawable.ic_lock)
            iconSize = themed.px(LockCoverLook.BUTTON_ICON_DP)
            iconPadding = themed.px(LockCoverLook.BUTTON_ICON_GAP_DP)
            cornerRadius = themed.px(LockCoverLook.BUTTON_CORNER_DP)
            insetTop = 0
            insetBottom = 0
            minHeight = themed.px(LockCoverLook.BUTTON_HEIGHT_DP)
            minimumHeight = minHeight
            val side = themed.px(LockCoverLook.BUTTON_SIDE_PADDING_DP)
            setPaddingRelative(side, paddingTop, side, paddingBottom)
            wear(LockCoverLook.unlockLabel)
            setOnClickListener { onUnlock() }
        }

    private fun text(
        themed: Context,
        words: String,
        look: TextLook,
        @AttrRes colour: Int,
    ): TextView =
        TextView(themed).apply {
            text = words
            wear(look)
            includeFontPadding = false
            spaceLines(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, look.lineHeightSp, resources.displayMetrics).roundToInt())
            setTextColor(MaterialColors.getColor(this, colour))
            gravity = Gravity.CENTER
        }

    private fun spaced(top: Int): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(WRAP, WRAP).apply {
            topMargin = top
        }

    private class Shown(
        val root: View,
        val behind: Behind,
        val statusIconsAreDark: Boolean,
    )

    private class Behind(
        private val view: View,
    ) {
        private val visibility = view.visibility

        fun shutOut() {
            view.visibility = View.INVISIBLE
        }

        fun letBackIn() {
            view.visibility = visibility
        }
    }
}

private class RoundedTile(
    private val cornerPx: Float,
) : ViewOutlineProvider() {
    override fun getOutline(
        view: View,
        outline: Outline,
    ) {
        outline.setRoundRect(0, 0, view.width, view.height, cornerPx)
    }
}

private fun TextView.wear(look: TextLook) {
    setTextSize(TypedValue.COMPLEX_UNIT_SP, look.sizeSp)
    letterSpacing = look.letterSpacingEm
    typeface = Typeface.create(Typeface.DEFAULT, look.weight, false)
}

/** Android adds line spacing only between lines, so half the leading pads the first and last lines as CSS line height does. */
private fun TextView.spaceLines(lineHeightPx: Int) {
    lineHeight = lineHeightPx
    val leading = maxOf(0, lineHeightPx - paint.getFontMetricsInt(null))
    setPadding(0, leading / 2, 0, leading - leading / 2)
}

private fun Context.px(dp: Float): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp, resources.displayMetrics).roundToInt()

private fun Context.appIconLayers(): Drawable =
    LayerDrawable(arrayOf(drawable(R.mipmap.ic_launcher_background), drawable(R.mipmap.ic_launcher_foreground)))

private fun Context.drawable(
    @DrawableRes id: Int,
): Drawable = requireNotNull(ContextCompat.getDrawable(this, id)) { "the lock screen needs drawable $id" }
