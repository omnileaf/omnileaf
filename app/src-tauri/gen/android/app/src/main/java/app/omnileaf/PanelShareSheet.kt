package app.omnileaf

import android.app.AlarmManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.FileProvider
import app.tauri.plugin.PluginManager
import java.io.File
import kotlin.time.Duration

private const val SHARES_FOLDER = "panel-share"

/** The system's share sheet, whose chosen app may read one share's link and nothing else, until the share's time is up. */
internal class PanelShareSheet(
    private val context: Context,
) {
    private val handler = Handler(Looper.getMainLooper())
    private val alarms = context.getSystemService(AlarmManager::class.java)
    private val shareEnds = AlarmManager.OnAlarmListener { PANEL_WORK.execute(::endSharesInTime) }
    private val authority = "${context.packageName}.fileprovider"
    val shares = PanelShares(File(context.cacheDir, SHARES_FOLDER), SystemClock::elapsedRealtime, ::revokeLink)

    fun open(file: File): Boolean {
        val shownActivity = PluginManager.activity ?: return false
        val link = linkTo(file)
        val share =
            Intent(Intent.ACTION_SEND)
                .setType(PNG_TYPE)
                .putExtra(Intent.EXTRA_STREAM, link)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        share.clipData = ClipData.newRawUri(null, link)
        return try {
            shownActivity.startActivity(Intent.createChooser(share, null))
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }

    /** Ends the shares a stopped app left open as well, since their timers went with it. */
    fun endSharesInTime() {
        shares.endInTime(::wakeIn)
    }

    /** Set again it replaces the alarm before it, and it counts on the clock the shares are stamped with. */
    private fun wakeIn(left: Duration) {
        val at = SystemClock.elapsedRealtime() + left.inWholeMilliseconds
        alarms.setExact(AlarmManager.ELAPSED_REALTIME, at, SHARES_FOLDER, shareEnds, handler)
    }

    private fun linkTo(file: File): Uri = FileProvider.getUriForFile(context, authority, file)

    private fun revokeLink(file: File) {
        context.revokeUriPermission(linkTo(file), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
}
