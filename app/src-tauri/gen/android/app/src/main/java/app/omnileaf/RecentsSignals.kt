package app.omnileaf

/** Recent apps takes the focus well within this, unless it does not open after all. */
private const val RECENTS_OPENS_WITHIN_MS = 1_000L

/** Far longer than the app has the focus between the notification shade closing and recent apps opening. */
private const val FOCUS_IS_KEPT_AFTER_MS = 1_000L

internal fun interface Delays {
    /** Answers with the way to call [action] off. */
    fun start(
        waitMs: Long,
        action: () -> Unit,
    ): () -> Unit
}

/** Hands what Android says about the app's window to the rule, with the waits Android says nothing at the end of. */
internal class RecentsSignals(
    private val rule: RecentsCoverRule,
    private val delays: Delays,
    private val onChanged: () -> Unit,
) {
    private var stopOpening: () -> Unit = {}
    private var stopKeeping: () -> Unit = {}

    fun frontChanged(isInFront: Boolean) {
        stopKeeping()
        if (isInFront) rule.cameToTheFront() else rule.leftTheFront()
        onChanged()
    }

    fun focusChanged(hasFocus: Boolean) {
        stopKeeping()
        if (hasFocus) {
            rule.gainedFocus()
            stopKeeping = delays.start(FOCUS_IS_KEPT_AFTER_MS, change(rule::keptFocus))
        } else {
            rule.lostFocus()
        }
        onChanged()
    }

    fun recentsAskedFor() {
        stopOpening()
        rule.recentsAskedFor()
        stopOpening = delays.start(RECENTS_OPENS_WITHIN_MS, change(rule::recentsWaitEnded))
        onChanged()
    }

    private fun change(tellTheRule: () -> Unit): () -> Unit =
        {
            tellTheRule()
            onChanged()
        }

    fun stop() {
        stopOpening()
        stopKeeping()
    }
}
