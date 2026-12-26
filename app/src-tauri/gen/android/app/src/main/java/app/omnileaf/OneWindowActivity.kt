package app.omnileaf

import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebView
import androidx.lifecycle.Lifecycle

/** The name wry gives the extra an activity reads the id of its window from. */
private const val WINDOW_ID_KEY = "__wryActivityId"

/** The app's one window, which outlives the activity that shows it and passes to the next one while the process lives. */
private var windowId: Int? = null

private fun Intent.showInTheSameWindow() {
    windowId?.let { putExtra(WINDOW_ID_KEY, it) }
}

/** Keeps the app's work going once Android closes its screen, and lets the next screen carry on with the same app. */
abstract class OneWindowActivity : TauriActivity() {
    protected var webView: WebView? = null
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        intent.showInTheSameWindow()
        super.onCreate(savedInstanceState)
        windowId = id
    }

    /** Tao ends the process with its last window, running work and all, unless a closing activity says another takes its place. */
    override fun isChangingConfigurations(): Boolean =
        lifecycle.currentState == Lifecycle.State.DESTROYED || super.isChangingConfigurations()

    override fun onWebViewCreate(webView: WebView) {
        this.webView = webView
    }

    /** Neither wry nor tauri ends the page of a closed activity, which would run on unseen beside the next one's. */
    override fun onDestroy() {
        super.onDestroy()
        webView?.let { page ->
            (page.parent as? ViewGroup)?.removeView(page)
            page.destroy()
        }
        webView = null
    }
}
