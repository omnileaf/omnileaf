package app.omnileaf

import android.content.pm.ActivityInfo
import android.os.Build
import kotlin.math.roundToInt

internal const val TABLET_SMALLEST_WIDTH_DP = 600

sealed interface ScreenOrientation {
    val isManual: Boolean
        get() =
            when (this) {
                FollowDevice, PortraitOnPhones -> false
                Portrait, Landscape -> true
            }

    fun requestedOn(smallestWidthDp: Int): Int

    data object FollowDevice : ScreenOrientation {
        override fun requestedOn(smallestWidthDp: Int): Int = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    data object Portrait : ScreenOrientation {
        override fun requestedOn(smallestWidthDp: Int): Int = ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
    }

    data object Landscape : ScreenOrientation {
        override fun requestedOn(smallestWidthDp: Int): Int = ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE
    }

    data object PortraitOnPhones : ScreenOrientation {
        override fun requestedOn(smallestWidthDp: Int): Int =
            if (smallestWidthDp < TABLET_SMALLEST_WIDTH_DP) {
                ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
            } else {
                ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
    }
}

internal fun screenOrientationFromCommand(value: String?): ScreenOrientation? =
    when (value) {
        "followDevice" -> ScreenOrientation.FollowDevice
        "portraitOnPhones" -> ScreenOrientation.PortraitOnPhones
        "portrait" -> ScreenOrientation.Portrait
        "landscape" -> ScreenOrientation.Landscape
        else -> null
    }

/** Android 16 and later ignore app orientation locks on large displays. */
internal fun supportsManualOrientation(
    sdk: Int,
    displayWidthDp: Float,
): Boolean =
    displayWidthDp.isFinite() && displayWidthDp > 0f &&
        (sdk < Build.VERSION_CODES.BAKLAVA || displayWidthDp.roundToInt() < TABLET_SMALLEST_WIDTH_DP)
