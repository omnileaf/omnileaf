package app.omnileaf

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentSender

/** The share sheet sends this once an app is chosen in it, and nothing when it is left. */
class SharedWithAnApp : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) = AppLocks.state.sharedWithAnApp()
}

internal fun Context.toldOfTheChosenApp(): IntentSender =
    PendingIntent.getBroadcast(this, 0, Intent(this, SharedWithAnApp::class.java), PendingIntent.FLAG_IMMUTABLE).intentSender
