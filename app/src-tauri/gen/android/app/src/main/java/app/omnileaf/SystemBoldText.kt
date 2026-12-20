package app.omnileaf

import android.content.res.Configuration

/** Android marks an unknown font weight adjustment with `Int.MAX_VALUE`, which would otherwise read as bold. */
internal fun isBoldText(fontWeightAdjustment: Int): Boolean =
    fontWeightAdjustment != Configuration.FONT_WEIGHT_ADJUSTMENT_UNDEFINED && fontWeightAdjustment > 0

internal class BoldTextChanges(
    tell: (Boolean) -> Unit,
) {
    private val changes = DistinctChanges(tell)

    fun follow(fontWeightAdjustment: Int) {
        changes.follow(isBoldText(fontWeightAdjustment))
    }
}
