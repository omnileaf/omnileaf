package app.omnileaf

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID
import kotlin.concurrent.thread

@InvokeArg
class LibraryBackupTransferArgs {
    lateinit var path: String
    var limit: Long = 0
    var exporting: Boolean = false
}

@TauriPlugin
class LibraryBackupPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val resolver = activity.applicationContext.contentResolver
    private var active: TransferRequest? = null

    private class TransferRequest(
        val invoke: Invoke,
        val host: AppCompatActivity,
        val file: File,
        val limit: Long,
        val exporting: Boolean,
    ) {
        var launcher: ActivityResultLauncher<Intent>? = null
        var worker: Thread? = null
    }

    @Command
    fun transfer(invoke: Invoke) {
        val host = presentingActivity(invoke) as? AppCompatActivity
        if (host == null || active != null) {
            invoke.resolve(JSObject().put("status", "unavailable"))
            return
        }
        val args = invoke.parseArgs(LibraryBackupTransferArgs::class.java)
        openPicker(TransferRequest(invoke, host, File(args.path), args.limit, args.exporting))
    }

    private fun openPicker(request: TransferRequest) {
        active = request
        try {
            val picker = newLauncher(request)
            request.launcher = picker
            picker.launch(backupPickerIntent(request.exporting))
        } catch (_: ActivityNotFoundException) {
            finish(request, "unavailable")
        } catch (_: IllegalStateException) {
            finish(request, "unavailable")
        } catch (_: SecurityException) {
            finish(request, "unavailable")
        }
    }

    /** Android may deliver an outstanding result after activity recreation, so each launch uses a fresh key. */
    private fun newLauncher(request: TransferRequest): ActivityResultLauncher<Intent> =
        request.host.activityResultRegistry.register(
            "library-backup-" + UUID.randomUUID(),
            ActivityResultContracts.StartActivityForResult(),
        ) { result -> onPicked(request, result) }

    private fun onPicked(
        request: TransferRequest,
        result: ActivityResult,
    ) {
        if (active !== request) return
        request.launcher?.unregister()
        request.launcher = null
        val uri = result.data?.data
        when (pickedBackup(result.resultCode == Activity.RESULT_OK, result.resultCode == Activity.RESULT_CANCELED, uri?.scheme)) {
            PickedBackup.Cancelled -> finish(request, "cancelled")
            PickedBackup.Failed -> finish(request, "failed")
            PickedBackup.Ready -> copyInBackground(request, requireNotNull(uri))
        }
    }

    private fun copyInBackground(
        request: TransferRequest,
        uri: Uri,
    ) {
        request.worker =
            thread(name = "library-backup-transfer") {
                val transfer =
                    if (request.exporting) {
                        exportBackup(
                            request.limit,
                            { request.file.inputStream() },
                            { resolver.openOutputStream(uri, "wt") },
                            { discardIncompleteDocument(uri) },
                        )
                    } else {
                        transferBackup(request.limit, { resolver.openInputStream(uri) }, { request.file.outputStream() })
                    }
                val status =
                    when (transfer) {
                        BackupTransfer.Copied -> "transferred"
                        BackupTransfer.TooLarge -> "tooLarge"
                        BackupTransfer.Failed -> "failed"
                    }
                request.host.runOnUiThread { finish(request, status) }
            }
    }

    private fun finish(
        request: TransferRequest,
        status: String,
    ) {
        if (active !== request) return
        active = null
        request.launcher?.unregister()
        request.invoke.resolve(JSObject().put("status", status))
    }

    private fun discardIncompleteDocument(uri: Uri) {
        try {
            DocumentsContract.deleteDocument(resolver, uri)
        } catch (_: FileNotFoundException) {
            Unit
        } catch (_: SecurityException) {
            Unit
        } catch (_: IllegalArgumentException) {
            Unit
        } catch (_: UnsupportedOperationException) {
            Unit
        } catch (_: IllegalStateException) {
            Unit
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        val request = active ?: return
        if (request.host === activity) {
            request.worker?.interrupt()
            finish(request, "unavailable")
        }
    }
}

private fun backupPickerIntent(exporting: Boolean): Intent =
    if (exporting) {
        Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, "Omnileaf Library.omnileaf-backup")
    } else {
        Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
    }
