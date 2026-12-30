package app.omnileaf

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat

/** Hears the screen go off while another app is in front too, though Android tells an app it has frozen only once that app runs again. */
internal class ScreenOff(
    private val onOff: (isMaybeLate: Boolean) -> Unit,
) : BroadcastReceiver() {
    fun startListening(context: Context) {
        ContextCompat.registerReceiver(context, this, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        if (intent.action == Intent.ACTION_SCREEN_OFF) onOff(isScreenOn(context) || isPhoneLocked(context))
    }
}
