package app.omnileaf

import java.time.Duration
import java.time.Instant

private const val ASKING_PAUSE_MS = 50L

/** How long to leave a page that has yet to hear of a tap before asking it again. */
internal val ASKING_PAUSE: Duration = Duration.ofMillis(ASKING_PAUSE_MS)

/** How long a Back may wait for a busy page's answer before Android takes it, so a stuck page never holds the app open. */
internal val ANSWER_LIMIT: Duration = Duration.ofSeconds(1)

internal enum class BackAnswer {
    STEPPED,
    NOWHERE,
    NONE,
}

/** A Back pressed after a tap, which the page is asked about until it has heard of the tap. */
internal class WaitingBack(
    private val history: WebHistory,
    private val watchdog: Watchdog,
    private val touchedAt: Instant,
    private val onAnswer: (BackAnswer) -> Unit,
) {
    private val answerBy = history.now() + ANSWER_LIMIT
    private val limit = watchdog.arm(ANSWER_LIMIT) { end(BackAnswer.NONE) }
    private var pause: Disarm? = null
    private var isOver = false

    fun ask() {
        history.stepBackAfterTouch(touchedAt, answerBy) { hasStepped ->
            when {
                isOver -> Unit
                hasStepped == null -> pause = watchdog.arm(ASKING_PAUSE, ::ask)
                hasStepped -> end(BackAnswer.STEPPED)
                else -> end(BackAnswer.NOWHERE)
            }
        }
    }

    fun letGo() {
        isOver = true
        limit.disarm()
        pause?.disarm()
    }

    private fun end(answer: BackAnswer) {
        letGo()
        onAnswer(answer)
    }
}
