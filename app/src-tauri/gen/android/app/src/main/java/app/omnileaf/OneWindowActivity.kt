package app.omnileaf

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import app.tauri.plugin.PluginManager

/** The name wry gives the extra an activity reads the id of its window from. */
private const val WINDOW_ID_KEY = "__wryActivityId"

/** The app's one window, which outlives the activity that shows it and passes to the next one while the process lives. */
private var windowId: Int? = null

private fun Intent.showInTheSameWindow() {
    windowId?.let { putExtra(WINDOW_ID_KEY, it) }
}

/** Whether no newer screen has taken this one's place, whose page now follows what a plugin tells it. */
internal fun Activity.isLastShown(): Boolean = PluginManager.activity === this

/** Keeps the app's work going once Android closes its screen, and lets the next screen carry on with the same app. */
abstract class OneWindowActivity : TauriActivity() {
    protected var webView: WebView? = null
        private set
    internal var onFrontChanged: (isInFront: Boolean) -> Unit = {}

    override fun onCreate(savedInstanceState: Bundle?) {
        intent.showInTheSameWindow()
        super.onCreate(savedInstanceState)
        windowId = id
        PluginManager.activity = this
    }

    /** Android 14 never lets go of a context that has asked for its [UI_MODE_SERVICE], and the web view asks the activity that shows it. */
    override fun getSystemService(name: String): Any? =
        if (name == UI_MODE_SERVICE) applicationContext.getSystemService(name) else super.getSystemService(name)

    /** Tao ends the process with its last window, running work and all, unless a closing activity says another takes its place. */
    override fun isChangingConfigurations(): Boolean =
        lifecycle.currentState == Lifecycle.State.DESTROYED || super.isChangingConfigurations()

    override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
        super.onTopResumedActivityChanged(isTopResumedActivity)
        onFrontChanged(isTopResumedActivity)
    }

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
