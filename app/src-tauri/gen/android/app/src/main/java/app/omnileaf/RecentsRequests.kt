package app.omnileaf

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat

/** The system names its reason for closing dialogs, and this one comes before recent apps draws anything. */
private const val REASON = "reason"
private const val RECENT_APPS = "recentapps"

@Suppress("DEPRECATION")
private const val CLOSING_DIALOGS = Intent.ACTION_CLOSE_SYSTEM_DIALOGS

/** Hears that recent apps was asked for, which is all Android 12 tells the app it was opened from. */
internal class RecentsRequests(
    private val context: Context,
    private val onAsked: () -> Unit,
) : BroadcastReceiver() {
    fun startListening() {
        ContextCompat.registerReceiver(context, this, IntentFilter(CLOSING_DIALOGS), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    fun stopListening() {
        context.unregisterReceiver(this)
    }

    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        if (intent.getStringExtra(REASON) == RECENT_APPS) onAsked()
    }
}
