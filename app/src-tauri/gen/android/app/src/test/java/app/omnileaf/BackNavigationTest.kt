package app.omnileaf

import androidx.activity.BackEventCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant

private val PRESSED_AT: Instant = Instant.parse("2026-12-28T12:00:00Z")

private val TOUCHED_AT: Instant = PRESSED_AT - Duration.ofMillis(30)

private class PageHistory : WebHistory {
    /** When each step back asked for has to be made by, or null for one that may take any time. */
    val limits = mutableListOf<Instant?>()
    val stepsBack
        get() = limits.size
    val touchesAskedAbout = mutableListOf<Instant>()
    var questions = 0
        private set
    private var answer: (Boolean?) -> Unit = {}
    private var tell: (Boolean?) -> Unit = {}

    override fun now(): Instant = PRESSED_AT

    override fun stepBack(onAnswered: (hasStepped: Boolean) -> Unit) {
        limits += null
        answer = { hasStepped -> onAnswered(hasStepped == true) }
    }

    override fun stepBackAfterTouch(
        touchedAt: Instant,
        answerBy: Instant,
        onAnswered: (hasStepped: Boolean?) -> Unit,
    ) {
        touchesAskedAbout += touchedAt
        limits += answerBy
        answer = onAnswered
    }

    override fun takesBackAfterTouch(
        touchedAt: Instant,
        onAnswered: (takesBack: Boolean?) -> Unit,
    ) {
        touchesAskedAbout += touchedAt
        questions += 1
        tell = onAnswered
    }

    fun answers(hasStepped: Boolean?) = answer(hasStepped)

    fun tells(takesBack: Boolean?) = tell(takesBack)
}

private class PassingTime : Watchdog {
    private class Alarm(
        val at: Duration,
        val onExpiry: () -> Unit,
    )

    private var now = Duration.ZERO
    private val alarms = mutableListOf<Alarm>()

    override fun arm(
        limit: Duration,
        onExpiry: () -> Unit,
    ): Disarm {
        val alarm = Alarm(now + limit, onExpiry)
        alarms += alarm
        return Disarm { alarms -= alarm }
    }

    fun pass(time: Duration) {
        now += time
        while (true) {
            val due = alarms.filter { it.at <= now }.minByOrNull { it.at } ?: return
            alarms -= due
            due.onExpiry()
        }
    }
}

private const val SCREEN_HEIGHT_PX = 2000f

/** Android gives a back from a button instead of a swipe the edge `BackEvent.EDGE_NONE`, which `BackEventCompat` 1.10 does not name. */
private const val BUTTON_BACK_EDGE = 2

private fun swipedTo(
    progress: Float,
    touchYPx: Float = 500f,
    edge: Int = BackEventCompat.EDGE_LEFT,
) = BackEventCompat(0f, touchYPx, progress, edge)

private fun positionAt(
    progress: Float,
    touchY: Float = 0.25f,
    edge: SwipeSide = SwipeSide.LEFT,
) = BackPosition(progress, edge, touchY)

private fun startedAt(
    progress: Float,
    touchY: Float = 0.25f,
    edge: SwipeSide = SwipeSide.LEFT,
) = BackGesture.Started(positionAt(progress, touchY, edge))

private fun movedTo(progress: Float) = BackGesture.Moved(positionAt(progress))

class BackNavigationTest {
    private val history = PageHistory()
    private val gestures = mutableListOf<BackGesture>()

    private val time = PassingTime()

    private var handedToAndroid = 0

    private val back =
        BackNavigation(history, screenHeightPx = { SCREEN_HEIGHT_PX }, watchdog = time) {
            handedToAndroid += 1
        }

    private fun watched(): BackNavigation =
        back.apply {
            followHistory(canGoBack = true)
            watch { gestures.add(it) }
        }

    @Test
    fun `stands down while the app lock covers the page`() {
        back.followHistory(canGoBack = true)

        back.followCover(isCovered = true)
        val whileCovered = back.isEnabled
        back.followHistory(canGoBack = true)
        val afterHistoryMoves = back.isEnabled
        back.followCover(isCovered = false)

        assertFalse(whileCovered)
        assertFalse(afterHistoryMoves)
        assertTrue(back.isEnabled)
    }

    @Test
    fun `leaves back to Android until the page has somewhere to go back to`() {
        val isTaken = back.isEnabled

        assertFalse(isTaken)
    }

    @Test
    fun `takes back once the page has somewhere to go back to`() {
        back.followHistory(canGoBack = true)

        assertTrue(back.isEnabled)
    }

    @Test
    fun `hands back to Android again at the first page`() {
        back.followHistory(canGoBack = true)

        back.followHistory(canGoBack = false)

        assertFalse(back.isEnabled)
    }

    @Test
    fun `goes back one page in the web view`() {
        back.followHistory(canGoBack = true)

        back.handleOnBackPressed()

        assertEquals(1, history.stepsBack)
    }

    @Test
    fun `reports where the back gesture started and how far it has moved`() {
        val watching = watched()

        watching.handleOnBackStarted(swipedTo(0f))
        watching.handleOnBackProgressed(swipedTo(0.4f))

        assertEquals(listOf(startedAt(0f), movedTo(0.4f)), gestures)
    }

    @Test
    fun `reports the edge a gesture started from and where the finger is down the screen`() {
        val watching = watched()

        watching.handleOnBackStarted(swipedTo(0f, touchYPx = 1500f, edge = BackEventCompat.EDGE_RIGHT))

        assertEquals(listOf(startedAt(0f, touchY = 0.75f, edge = SwipeSide.RIGHT)), gestures)
    }

    @Test
    fun `reports a back gesture taken back`() {
        val watching = watched()
        watching.handleOnBackStarted(swipedTo(0f))

        watching.handleOnBackCancelled()

        assertEquals(listOf(startedAt(0f), BackGesture.Cancelled), gestures)
    }

    @Test
    fun `still goes back itself when a watched gesture finishes`() {
        val watching = watched()
        watching.handleOnBackStarted(swipedTo(0f))

        watching.handleOnBackPressed()

        assertEquals(1 to listOf(startedAt(0f)), history.stepsBack to gestures)
    }

    @Test
    fun `leaves the app when the page had nowhere to go back to`() {
        back.followHistory(canGoBack = true)
        back.handleOnBackPressed()

        history.answers(hasStepped = false)

        assertEquals(1, handedToAndroid)
    }

    @Test
    fun `stays in the app when the page stepped back`() {
        back.followHistory(canGoBack = true)
        back.handleOnBackPressed()

        history.answers(hasStepped = true)

        assertEquals(0, handedToAndroid)
    }

    @Test
    fun `stays in the app while the page is too busy to answer`() {
        back.followHistory(canGoBack = true)

        back.handleOnBackPressed()

        assertEquals(0, handedToAndroid)
    }

    @Test
    fun `takes a button's back, which has no finger, as halfway down the screen`() {
        val watching = watched()

        watching.handleOnBackStarted(BackEventCompat(Float.NaN, Float.NaN, 0f, BUTTON_BACK_EDGE))

        assertEquals(listOf(startedAt(0f, touchY = 0.5f)), gestures)
    }

    @Test
    fun `takes back from a tap on, before the page has told of anything`() {
        back.tapped(TOUCHED_AT)

        assertTrue(back.isEnabled)
        assertEquals(0, history.questions)
    }

    @Test
    fun `hands back to Android once the page has heard of a tap that opened nothing`() {
        back.tapped(TOUCHED_AT)

        time.pass(ASKING_PAUSE)
        val beforeTheAnswer = back.isEnabled
        history.tells(takesBack = false)

        assertTrue(beforeTheAnswer)
        assertFalse(back.isEnabled)
        assertEquals(listOf(TOUCHED_AT), history.touchesAskedAbout)
    }

    @Test
    fun `asks again after a pause while the page has yet to hear of the tap`() {
        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)

        history.tells(takesBack = null)
        val askedAtOnce = history.questions
        time.pass(ASKING_PAUSE)
        val stillTaken = back.isEnabled
        history.tells(takesBack = false)

        assertEquals(1 to 2, askedAtOnce to history.questions)
        assertTrue(stillTaken)
        assertFalse(back.isEnabled)
    }

    @Test
    fun `hands back to Android when the page never hears of the tap`() {
        back.tapped(TOUCHED_AT)

        repeat(MOST_UNHEARD + 1) {
            assertTrue(back.isEnabled)
            time.pass(ASKING_PAUSE)
            history.tells(takesBack = null)
        }

        assertFalse(back.isEnabled)
    }

    @Test
    fun `counts the answers anew for each tap`() {
        back.tapped(TOUCHED_AT)
        repeat(MOST_UNHEARD) {
            time.pass(ASKING_PAUSE)
            history.tells(takesBack = null)
        }

        back.tapped(PRESSED_AT)
        time.pass(ASKING_PAUSE)
        history.tells(takesBack = null)

        assertTrue(back.isEnabled)
        assertEquals(PRESSED_AT, history.touchesAskedAbout.last())
    }

    @Test
    fun `keeps back when the page answers that another is opening`() {
        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)

        history.tells(takesBack = true)
        back.handleOnBackPressed()

        assertTrue(back.isEnabled)
        assertEquals(listOf(null), history.limits)
    }

    @Test
    fun `keeps back when the page tells of another opening before its earlier no arrives`() {
        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)
        back.followHistory(canGoBack = true)

        history.tells(takesBack = false)

        assertTrue(back.isEnabled)
    }

    @Test
    fun `keeps back when the page tells of another opening before its last word of an unheard tap arrives`() {
        back.tapped(TOUCHED_AT)
        repeat(MOST_UNHEARD) {
            time.pass(ASKING_PAUSE)
            history.tells(takesBack = null)
        }
        time.pass(ASKING_PAUSE)
        back.followHistory(canGoBack = true)

        history.tells(takesBack = null)

        assertTrue(back.isEnabled)
    }

    @Test
    fun `asks nothing about a tap on a page with something to go back to`() {
        back.followHistory(canGoBack = true)

        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)

        assertTrue(back.isEnabled)
        assertEquals(0, history.questions)
    }

    @Test
    fun `heeds no answer about an earlier tap`() {
        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)
        back.tapped(PRESSED_AT)

        history.tells(takesBack = false)

        assertTrue(back.isEnabled)
    }

    @Test
    fun `stays in the app for a back right after a tap that opens a page`() {
        back.tapped(TOUCHED_AT)

        back.handleOnBackPressed()
        history.answers(hasStepped = true)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 0, history.stepsBack to handedToAndroid)
        assertEquals(TOUCHED_AT, history.touchesAskedAbout.first())
    }

    @Test
    fun `asks for the step again until a page that a back overtook has heard of the tap`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()

        repeat(3) {
            history.answers(hasStepped = null)
            time.pass(ASKING_PAUSE)
        }
        history.answers(hasStepped = true)
        time.pass(ANSWER_LIMIT)

        assertEquals(4 to 0, history.stepsBack to handedToAndroid)
        assertEquals(listOf(PRESSED_AT + ANSWER_LIMIT), history.limits.distinct())
    }

    @Test
    fun `leaves for a back once the page has heard of a tap that opened nothing`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        history.answers(hasStepped = null)
        time.pass(ASKING_PAUSE)
        val beforeTheLastAnswer = handedToAndroid

        history.answers(hasStepped = false)

        assertEquals(0 to 1, beforeTheLastAnswer to handedToAndroid)
        assertFalse(back.isEnabled)
    }

    @Test
    fun `leaves once when a stuck page never answers, and heeds no answer after that`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()

        time.pass(ANSWER_LIMIT)
        history.answers(hasStepped = false)
        history.answers(hasStepped = null)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 1, history.stepsBack to handedToAndroid)
        assertFalse(back.isEnabled)
    }

    @Test
    fun `leaves when the page never hears of the tap a back came after`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        history.answers(hasStepped = null)

        time.pass(ANSWER_LIMIT)

        assertEquals(1, handedToAndroid)
        assertFalse(back.isEnabled)
    }

    @Test
    fun `waits for a busy page that has told of another opening`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.followHistory(canGoBack = true)

        time.pass(ANSWER_LIMIT)
        history.answers(hasStepped = true)
        back.followHistory(canGoBack = false)

        assertEquals(0, handedToAndroid)
        assertEquals(listOf(PRESSED_AT + ANSWER_LIMIT, null), history.limits)
        assertFalse(back.isEnabled)
    }

    @Test
    fun `leaves when a busy page that told of another opening has none to step back from after all`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.followHistory(canGoBack = true)
        time.pass(ANSWER_LIMIT)

        history.answers(hasStepped = false)

        assertEquals(1, handedToAndroid)
    }

    @Test
    fun `keeps back for a second one while the first still waits for its answer`() {
        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)
        back.handleOnBackPressed()

        history.tells(takesBack = false)

        assertTrue(back.isEnabled)
        assertEquals(0, handedToAndroid)
    }

    @Test
    fun `lets a newer tap win over a back still waiting`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()

        back.tapped(PRESSED_AT)
        history.answers(hasStepped = false)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 0, history.stepsBack to handedToAndroid)
    }

    @Test
    fun `lets go of a waiting back once the app lock covers the page`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        history.answers(hasStepped = null)

        back.followCover(isCovered = true)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 0, history.stepsBack to handedToAndroid)
    }

    @Test
    fun `asks about the tap again once the app lock's cover has let go of its back`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        history.answers(hasStepped = null)

        back.followCover(isCovered = true)
        back.followCover(isCovered = false)
        val beforeTheAnswer = back.isEnabled
        history.tells(takesBack = false)

        assertTrue(beforeTheAnswer)
        assertFalse(back.isEnabled)
        assertEquals(1, history.questions)
    }

    @Test
    fun `hands back to Android once a swipe right after a tap has called off what the tap opened`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackStarted(swipedTo(0f))
        back.handleOnBackPressed()
        history.answers(hasStepped = true)

        history.tells(takesBack = false)

        assertFalse(back.isEnabled)
        assertEquals(0, handedToAndroid)
    }

    @Test
    fun `keeps back until a swipe begun right after a tap has ended`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackStarted(swipedTo(0f))
        time.pass(ASKING_PAUSE)
        val whileSwiping = back.isEnabled to history.questions

        back.handleOnBackCancelled()
        history.tells(takesBack = false)

        assertEquals(true to 0, whileSwiping)
        assertFalse(back.isEnabled)
    }

    @Test
    fun `keeps back when the page answers in the middle of a swipe`() {
        back.tapped(TOUCHED_AT)
        time.pass(ASKING_PAUSE)
        back.handleOnBackStarted(swipedTo(0f))

        history.tells(takesBack = false)

        assertTrue(back.isEnabled)
    }

    @Test
    fun `shows the page no swipe that may only leave the app`() {
        back.watch { gestures.add(it) }
        back.tapped(TOUCHED_AT)

        back.handleOnBackStarted(swipedTo(0f))
        back.handleOnBackProgressed(swipedTo(0.4f))
        back.followHistory(canGoBack = true)
        back.handleOnBackProgressed(swipedTo(0.5f))
        back.handleOnBackCancelled()

        assertEquals(emptyList<BackGesture>(), gestures)
    }

    @Test
    fun `is off while it hands a back to Android`() {
        var wasEnabled = true
        lateinit var handing: BackNavigation
        handing = BackNavigation(history, { SCREEN_HEIGHT_PX }, time) { wasEnabled = handing.isEnabled }
        handing.followHistory(canGoBack = true)

        handing.handleOnBackPressed()
        history.answers(hasStepped = false)

        assertFalse(wasEnabled)
    }

    @Test
    fun `hands back to Android once a back has called off what a tap opened`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        history.answers(hasStepped = true)

        history.tells(takesBack = false)

        assertFalse(back.isEnabled)
        assertEquals(0, handedToAndroid)
    }

    @Test
    fun `counts two backs after one tap one after the other, and leaves once`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.handleOnBackPressed()
        val askedAtOnce = history.stepsBack

        history.answers(hasStepped = true)
        val afterTheFirst = handedToAndroid
        history.answers(hasStepped = false)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 2, askedAtOnce to history.stepsBack)
        assertEquals(0 to 1, afterTheFirst to handedToAndroid)
    }

    @Test
    fun `leaves once for two backs after a tap that opened nothing`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.handleOnBackPressed()

        history.answers(hasStepped = false)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 1, history.stepsBack to handedToAndroid)
    }

    @Test
    fun `leaves once for two backs on a stuck page`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.handleOnBackPressed()

        time.pass(ANSWER_LIMIT)
        time.pass(ANSWER_LIMIT)

        assertEquals(1 to 1, history.stepsBack to handedToAndroid)
    }

    @Test
    fun `passes on each of two backs to a busy page that has told of another opening`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.handleOnBackPressed()
        back.followHistory(canGoBack = true)

        time.pass(ANSWER_LIMIT)

        assertEquals(listOf(PRESSED_AT + ANSWER_LIMIT, null, null), history.limits)
        assertEquals(0, handedToAndroid)
    }

    @Test
    fun `forgets every back still waiting once a newer tap is made`() {
        back.tapped(TOUCHED_AT)
        back.handleOnBackPressed()
        back.handleOnBackPressed()

        back.tapped(PRESSED_AT)
        back.handleOnBackPressed()
        history.answers(hasStepped = true)

        assertEquals(2 to 0, history.stepsBack to handedToAndroid)
    }
}
