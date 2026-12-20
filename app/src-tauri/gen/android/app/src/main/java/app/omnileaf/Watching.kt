package app.omnileaf

import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel

@InvokeArg
class Watching {
    lateinit var channel: Channel
}
