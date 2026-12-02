package app.omnileaf

import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel

@InvokeArg
class WatchingSetting {
    lateinit var channel: Channel
}
