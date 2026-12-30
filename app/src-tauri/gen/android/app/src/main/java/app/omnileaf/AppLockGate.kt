package app.omnileaf

import android.app.Activity
import android.content.res.Configuration
import android.view.ViewTreeObserver
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

internal class AppLockCoverCallbacks(
    val onStatusBarChanged: (Boolean?) -> Unit,
    val onCovered: (Boolean) -> Unit,
)

/** A screen closed with Back stops only after the next one shows, so it says so as it pauses, and one taken out of Recents as it goes. */
private class ScreenClosing(
    private val activity: Activity,
    private val onClosing: () -> Unit,
) : DefaultLifecycleObserver {
    override fun onPause(owner: LifecycleOwner) = sayWhenClosing()

    override fun onDestroy(owner: LifecycleOwner) = sayWhenClosing()

    private fun sayWhenClosing() {
        if (activity.isFinishing) onClosing()
    }
}

internal class AppLockGate(
    private val activity: FragmentActivity,
    private val coverCallbacks: AppLockCoverCallbacks,
    private val state: LockState = AppLocks.state,
) : DefaultLifecycleObserver {
    private val screen = LockedScreen()
    private val choices = AppLockChoices(activity.applicationContext)
    private val cover = LockCover(activity, onUnlock = ::ask, onStatusBarChanged = coverCallbacks.onStatusBarChanged)
    private val prompt = LockPrompt()
    private var keepsBackOut: OnBackPressedCallback? = null
    private var drawnFor = Configuration(activity.resources.configuration)

    /** System UI cancels a screen lock prompt that opens before the app's task is back on top, which can come after onStart. */
    private val asksOnceFocused =
        ViewTreeObserver.OnWindowFocusChangeListener { hasFocus ->
            if (hasFocus && prompt.focusArrived()) ask()
        }

    /** The window may have had its focus for a while by now, which then brings no prompt. */
    private val coverWhatShows: () -> Unit = {
        showCover()
        if (activity.hasWindowFocus() && prompt.focusArrived()) ask()
    }

    val isCovering: Boolean
        get() = cover.isShown

    fun watch() {
        AppLocks.listenForScreenOff(activity)
        activity.window.decorView.viewTreeObserver
            .addOnWindowFocusChangeListener(asksOnceFocused)
        activity.lifecycle.addObserver(this)
        activity.lifecycle.addObserver(ScreenClosing(activity) { state.closed(screen) })
    }

    fun followConfiguration(configuration: Configuration) {
        val changes = drawnFor.diff(configuration)
        drawnFor = Configuration(configuration)
        if (changesWhatTheCoverDraws(changes)) cover.redraw(choices.wordsToShow())
    }

    fun openedOwnScreen() {
        state.openedOwnScreen()
    }

    /** Whoever opens the app anew may not be who left it for its own picker or share sheet. */
    fun openedAnew() {
        if (state.openedAnew(choices.isOn, choices.lockAfter)) showCover()
    }

    override fun onStart(owner: LifecycleOwner) {
        AppLocks.nowShows(coverWhatShows)
        if (state.returned(screen, choices.isOn, choices.lockAfter)) showCover() else hideCover()
    }

    override fun onResume(owner: LifecycleOwner) {
        state.resumed()
    }

    override fun onStop(owner: LifecycleOwner) {
        AppLocks.noLongerShows(coverWhatShows)
        state.left(
            screen,
            isStillInTheApp = prompt.isStillInTheApp(activity.isChangingConfigurations),
            isScreenOn = isScreenOn(activity),
        )
    }

    private fun showCover() {
        prompt.waitForFocus()
        if (cover.isShown) return
        cover.show(choices.wordsToShow())
        keepsBackOut =
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    activity.moveTaskToBack(true)
                }
            }.also { activity.onBackPressedDispatcher.addCallback(activity, it) }
        coverCallbacks.onCovered(true)
    }

    private fun hideCover() {
        if (!cover.isShown) return
        cover.hide()
        keepsBackOut?.remove()
        keepsBackOut = null
        coverCallbacks.onCovered(false)
    }

    private fun ask() {
        if (!state.isCovered || !prompt.open()) return
        val words = choices.wordsToShow()
        activity.askForScreenLock(words.prompt) { answer ->
            prompt.close()
            when (state.answered(screen, answer)) {
                LockOutcome.STAY_COVERED -> {
                    Unit
                }

                LockOutcome.UNCOVER -> {
                    hideCover()
                }

                LockOutcome.TURN_OFF -> {
                    choices.turn(isOn = false)
                    hideCover()
                    Toast.makeText(activity, words.turnedOff, Toast.LENGTH_LONG).show()
                }
            }
        }
    }
}
