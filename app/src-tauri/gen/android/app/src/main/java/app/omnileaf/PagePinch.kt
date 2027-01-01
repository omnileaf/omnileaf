package app.omnileaf

import android.webkit.WebView

/** Android's web view ignores two fingers unless its zoom controls are on, and the page's viewport tag then says where they may zoom. */
internal fun WebView.followPinches() {
    settings.builtInZoomControls = true
    settings.displayZoomControls = false
}
