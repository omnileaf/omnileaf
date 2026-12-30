package app.omnileaf

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.core.content.FileProvider
import java.io.File

private const val SHARES_FOLDER = "panel-share"

/** Outside the folder that links open, so no app a panel goes to can learn which book it is from. */
private const val SHARED_BOOKS_FOLDER = "panel-share-books"

internal fun panelLink(
    context: Context,
    file: File,
): Uri = FileProvider.getUriForFile(context, "${context.packageName}.panelshares", file)

internal fun panelShares(
    context: Context,
    revoke: (File) -> Unit = {},
) = PanelShares(
    File(context.cacheDir, SHARES_FOLDER),
    SharedBooks(File(context.cacheDir, SHARED_BOOKS_FOLDER)),
    SystemClock::elapsedRealtime,
    revoke,
)

/**
 * Checks a share's time and the app lock as its link is opened, because Android stops the timers of an app that is no longer in use.
 * It asks about the phone itself too, since such an app may not have heard yet that the phone was put down.
 */
class PanelShareProvider : FileProvider() {
    override fun openFile(
        uri: Uri,
        mode: String,
    ): ParcelFileDescriptor? {
        val attached = requireNotNull(context) { "a provider answers only once it is attached" }
        val lock = AppLockChoices(attached)
        val isPhonePutDown = !isScreenOn(attached) || isPhoneLocked(attached)
        val isAppLocked = AppLocks.state.isLocked(lock.isOn, lock.lockAfter) || (lock.isOn && isPhonePutDown)
        return panelShares(attached).whileShared(uri.pathSegments, isAppLocked) { super.openFile(uri, mode) }
    }
}
