package app.omnileaf

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import app.tauri.plugin.PluginManager
import java.io.File
import kotlin.time.Duration

/** Android closes a sheet in a task of its own once it is out of sight, so app lock never comes up under one that still shows the crop. */
private const val CLOSES_OUT_OF_SIGHT = Intent.FLAG_ACTIVITY_NEW_TASK

/** The system's share sheet, whose chosen app may read one share's link and nothing else, until the share's time is up. */
internal class PanelShareSheet(
    private val context: Context,
) {
    private val handler = Handler(Looper.getMainLooper())
    private val shareEnds = Runnable { PANEL_WORK.execute(::endSharesInTime) }
    val shares = panelShares(context, ::revokeLink)

    fun open(file: File): Boolean {
        val shownActivity = PluginManager.activity ?: return false
        val link = panelLink(context, file)
        val share =
            Intent(Intent.ACTION_SEND)
                .setType(PNG_TYPE)
                .putExtra(Intent.EXTRA_STREAM, link)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        share.clipData = ClipData.newRawUri(null, link)
        val sheet = Intent.createChooser(share, null, context.toldOfTheChosenApp())
        if (AppLockChoices(context).isOn) sheet.addFlags(CLOSES_OUT_OF_SIGHT)
        return try {
            shownActivity.startActivity(sheet)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }

    /** Ends every share off the main thread, once a crop still being written has its file, then runs [ended]. */
    fun endShares(ended: () -> Unit = {}) {
        PANEL_WORK.execute {
            shares.endAll()
            ended()
        }
    }

    /** Tidies up the files of ended shares, whose links [PanelShareProvider] already refuses. */
    fun endSharesInTime() {
        shares.endInTime(::wakeIn)
    }

    private fun wakeIn(left: Duration) {
        handler.removeCallbacks(shareEnds)
        handler.postDelayed(shareEnds, left.inWholeMilliseconds)
    }

    private fun revokeLink(file: File) {
        context.revokeUriPermission(panelLink(context, file), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
}
