package app.omnileaf

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.core.content.FileProvider
import java.io.File

private const val SHARES_FOLDER = "panel-share"

internal fun panelLink(
    context: Context,
    file: File,
): Uri = FileProvider.getUriForFile(context, "${context.packageName}.panelshares", file)

internal fun panelShares(
    context: Context,
    revoke: (File) -> Unit = {},
) = PanelShares(File(context.cacheDir, SHARES_FOLDER), SystemClock::elapsedRealtime, revoke)

/** Checks a share's time as its link is opened, because Android stops the timers of an app that is no longer in use. */
class PanelShareProvider : FileProvider() {
    override fun openFile(
        uri: Uri,
        mode: String,
    ): ParcelFileDescriptor? {
        val shares = panelShares(requireNotNull(context) { "a provider answers only once it is attached" })
        return shares.whileShared(uri.pathSegments) { super.openFile(uri, mode) }
    }
}
