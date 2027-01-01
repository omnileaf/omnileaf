package app.omnileaf

import android.app.KeyguardManager
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView
import androidx.core.graphics.drawable.toDrawable
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle

class MainActivity : OneWindowActivity() {
    private val remembered by lazy { RememberedTheme(this) }
    private var pageBackdrop: PageBackdrop? = null
    internal val reportWebView: WebView?
        get() =
            webView?.takeIf { view ->
                val appIsActive = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) && hasWindowFocus()
                val webViewIsVisible = appIsActive && view.isAttachedToWindow && view.isShown
                val deviceIsUnlocked = getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == false
                val contentIsUnlocked = deviceIsUnlocked && !appLock.isCovering
                val windowIsSecure = window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0
                webViewIsVisible && contentIsUnlocked && !windowIsSecure
            }
    private var orientation: ScreenOrientation = ScreenOrientation.PortraitOnPhones
    internal val reportScreenshots = ReportScreenshots()
    internal val volumeKeys = VolumeKeyCapture()
    internal val launchRequests = LaunchRequests(ChosenIconActions)
    private val insetsController
        get() = WindowCompat.getInsetsController(window, window.decorView)
    internal val statusBarAppearance =
        StatusBarAppearance(
            current = { insetsController.isAppearanceLightStatusBars },
            draw = { insetsController.isAppearanceLightStatusBars = it },
        )
    private val panelShareSheet by lazy { PanelShareSheet(applicationContext) }
    private val appLock by lazy {
        val coverCallbacks =
            AppLockCoverCallbacks(
                onStatusBarChanged = statusBarAppearance::showCover,
                onCovered = { isCovered ->
                    backNavigation?.followCover(isCovered)
                    if (isCovered) {
                        reportScreenshots.clear()
                        NativePanelPreviews.revoke()
                        panelShareSheet.endShares()
                        webView?.evaluateJavascript(BLUR_FOCUSED_FIELD, null)
                        webView?.evaluateJavascript(REPORT_SCREENSHOTS_FORGOTTEN, null)
                        webView?.evaluateJavascript(PANEL_EXPORT_REVOKED, null)
                    } else {
                        webView?.evaluateJavascript(LOCK_COVER_LIFTED, null)
                    }
                },
            )
        AppLockGate(this, coverCallbacks)
    }
    internal val recentsGuard by lazy {
        RecentsGuard(this) {
            val theme = surfaceTheme(remembered.theme())
            val shell = { shellSurface(theme, remembered.colours().unresolved()).colour }
            pageBackdrop?.coverColour(theme, shell) ?: shell()
        }
    }

    internal var backNavigation: BackNavigation? = null
        private set
    internal var touchFeedback: TouchFeedback? = null
        private set

    override val handleBackNavigation = false

    override fun onCreate(savedInstanceState: Bundle?) {
        val startingTheme = remembered.theme()
        val startingBackground = shellSurface(surfaceTheme(startingTheme), remembered.colours().unresolved())
        launchRequests.takeCreating(intent.launchIntent(), savedInstanceState?.savedScreen())
        showStartingBarIcons(startingTheme)
        showTheAppBehindTheNavigationButtons()
        turnScreen(resources.configuration)
        showPageBackground(startingBackground)
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) appLock.openedAnew()
        appLock.watch()
        recentsGuard.watch()
        lifecycle.addObserver(reportScreenshots)
    }

    override fun onNewIntent(intent: Intent) {
        appLock.openedAnew()
        super.onNewIntent(intent)
        launchRequests.take(intent.launchIntent())
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        launchRequests.routeToSave(webView?.url)?.let { route -> outState.putString(OPEN_ROUTE_KEY, route) }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        turnScreen(newConfig)
        webView?.followFontScale(newConfig)
        appLock.followConfiguration(newConfig)
        recentsGuard.refresh()
    }

    /** AndroidX's Activity Result API and startActivity still launch every screen through this deprecated override. */
    @Suppress("OVERRIDE_DEPRECATION")
    override fun startActivityForResult(
        intent: Intent,
        requestCode: Int,
        options: Bundle?,
    ) {
        super.startActivityForResult(intent, requestCode, options)
        if (isOwnScreen(intent.action)) appLock.openedOwnScreen()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean =
        (!appLock.isCovering && volumeKeys.handle(event.toKeyPress())) || super.dispatchKeyEvent(event)

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        SystemInsets(webView).attach()
        webView.followFontScale(resources.configuration)
        webView.followPinches()
        touchFeedback = TouchFeedback(webView) { hasWindowFocus() && !appLock.isCovering }
        backNavigation =
            BackNavigation(
                WebViewHistory(webView),
                screenHeightPx = { webView.rootView.height.toFloat() },
                watchdog = ScreenWatchdog(webView),
                handBackToAndroid = ::goBackAsAndroidDoes,
            ).also {
                onTap = it::tapped
                it.followCover(appLock.isCovering)
                onBackPressedDispatcher.addCallback(this, it)
            }
        pageBackdrop?.let { webView.setBackgroundColor(it.colour) }
    }

    internal fun showPageBackground(surface: PageSurface) {
        pageBackdrop = PageBackdrop(surface.colour, surfaceTheme(remembered.theme()))
        window.setBackgroundDrawable(surface.colour.toDrawable())
        webView?.let { page ->
            page.setBackgroundColor(surface.colour)
            recentsGuard.refresh()
        }
        colourRecentsCard(surface) { style ->
            val recentsTheme = resources.newTheme().apply { setTo(theme) }
            onApplyThemeResource(recentsTheme, style, false)
        }
    }

    fun orient(orientation: ScreenOrientation) {
        if (!orientation.isManual) {
            this.orientation = orientation
        }
        requestedOrientation = orientation.requestedOn(resources.configuration.smallestScreenWidthDp)
        this.orientation = orientation
    }

    private fun turnScreen(configuration: Configuration) {
        if (orientation.isManual && !supportsReaderOrientation()) {
            orientation = ScreenOrientation.FollowDevice
        }
        requestedOrientation = orientation.requestedOn(configuration.smallestScreenWidthDp)
    }
}

/** Chromium draws an open select's options in a window of its own, above anything drawn over the page. */
private const val BLUR_FOCUSED_FIELD = "document.activeElement?.blur()"
private const val REPORT_SCREENSHOTS_FORGOTTEN = "dispatchEvent(new Event('omnileaf-report-screenshots-forgotten'))"

private const val LOCK_COVER_LIFTED = "dispatchEvent(new Event('omnileaf-lock-cover-lifted'))"

private const val PANEL_EXPORT_REVOKED = "dispatchEvent(new Event('omnileaf-panel-export-revoked'))"

private const val OPEN_ROUTE_KEY = "app.omnileaf.OPEN_ROUTE"

private fun Bundle.savedScreen(): SavedScreen = SavedScreen(getString(OPEN_ROUTE_KEY))
