package app.omnileaf

import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import app.tauri.plugin.PluginManager

/** Whether the page can tell the reader something itself, which it cannot while its screen is paused. */
internal fun isPageSeen(): Boolean =
    (PluginManager.activity as? ComponentActivity)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) == true
