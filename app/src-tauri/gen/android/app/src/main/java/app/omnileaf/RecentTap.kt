package app.omnileaf

import java.time.Instant

/** More answers than a page gives before it hears of a tap, which it never does of one that something over it took. */
internal const val MOST_UNHEARD = 9

internal interface TapOutcomes {
    /** What the page last told by itself, which it does a moment after it begins to open another. */
    val canGoBack: Boolean

    fun hasSettled(takesBack: Boolean)

    fun leave()
}

/** Covers the time after a tap in which a page may be opening while the app has yet to hear of it, so that a Back in it asks the page. */
internal class RecentTap(
    private val history: WebHistory,
    private val watchdog: Watchdog,
    private val outcomes: TapOutcomes,
) {
    private var touchedAt = Instant.EPOCH
    private var pause: Disarm? = null
    private var questions = 0
    private var unheard = 0
    private var waiting: WaitingBack? = null
    private var backsBehind = 0

    var isUnsettled = false
        private set

    /** Keeps the outcome open while a swipe is under way, which Android would cancel if Back changed hands in the middle of it. */
    var isSwiping = false
        set(value) {
            field = value
            settle()
        }

    fun made(touchedAt: Instant) {
        forget()
        this.touchedAt = touchedAt
        unheard = 0
        isUnsettled = true
        pause = watchdog.arm(ASKING_PAUSE, ::settle)
    }

    fun pressBack() {
        backsBehind += 1
        if (waiting == null) askForNextBack()
    }

    /** Lets go of every Back still waiting, and asks the page again about the tap, which they would have settled. */
    fun forgetBack() {
        waiting?.letGo()
        waiting = null
        backsBehind = 0
        settle()
    }

    fun forget() {
        pause?.disarm()
        questions += 1
        isUnsettled = false
        forgetBack()
    }

    /** Several Backs count one after another, since what the first of them steps back from decides where the next one goes. */
    private fun askForNextBack() {
        backsBehind -= 1
        waiting = WaitingBack(history, watchdog, touchedAt, ::end).also { it.ask() }
    }

    private fun end(answer: BackAnswer) {
        waiting = null
        when {
            answer == BackAnswer.STEPPED -> {
                if (backsBehind > 0) askForNextBack() else settle()
            }

            answer == BackAnswer.NONE && outcomes.canGoBack -> {
                val backs = backsBehind + 1
                forgetBack()
                repeat(backs) { history.stepBack { hasStepped -> if (!hasStepped) outcomes.leave() } }
            }

            else -> {
                outcomes.leave()
            }
        }
    }

    private fun settle() {
        when {
            !canSettle() -> Unit
            outcomes.canGoBack -> settleOn(takesBack = true)
            else -> ask()
        }
    }

    private fun ask() {
        pause?.disarm()
        questions += 1
        val question = questions
        history.takesBackAfterTouch(touchedAt) { takesBack ->
            when {
                question != questions || !canSettle() -> {
                    Unit
                }

                takesBack != null -> {
                    settleOn(takesBack)
                }

                unheard == MOST_UNHEARD -> {
                    settleOn(takesBack = false)
                }

                else -> {
                    unheard += 1
                    pause = watchdog.arm(ASKING_PAUSE, ::settle)
                }
            }
        }
    }

    private fun canSettle(): Boolean = isUnsettled && waiting == null && !isSwiping

    /** The page may have told of another opening since it gave this answer. */
    private fun settleOn(takesBack: Boolean) {
        isUnsettled = false
        outcomes.hasSettled(takesBack || outcomes.canGoBack)
    }
}
