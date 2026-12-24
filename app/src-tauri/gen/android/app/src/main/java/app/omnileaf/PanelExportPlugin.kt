package app.omnileaf

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

internal const val PNG_TYPE = "image/png"

internal val PANEL_WORK: ExecutorService =
    Executors.newCachedThreadPool { run -> Thread(run, "panel-export").apply { isDaemon = true } }

@InvokeArg
class ProposedPanelArgs {
    lateinit var name: String
}

@InvokeArg
class ApprovedPanelArgs {
    lateinit var token: String
}

@InvokeArg
class ApprovedShareArgs {
    lateinit var token: String
    lateinit var name: String
}

@TauriPlugin
class PanelExportPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private val previews: PanelPreviews = NativePanelPreviews
    private val picked = AtomicReference<PickedPanel.Usable>()
    private val sheet = PanelShareSheet(activity.applicationContext)

    override fun load(webView: WebView) {
        PANEL_WORK.execute(sheet::endSharesInTime)
    }

    override fun onResume(activity: AppCompatActivity) {
        PANEL_WORK.execute(sheet::endSharesInTime)
    }

    @Command
    fun pickPanelDocument(invoke: Invoke) {
        val name = invoke.parseArgs(ProposedPanelArgs::class.java).name
        val picker =
            Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(PNG_TYPE)
                .putExtra(Intent.EXTRA_TITLE, name)
        try {
            startActivityForResult(invoke, picker, "panelDocumentPicked")
        } catch (_: ActivityNotFoundException) {
            answer(invoke, PanelEnding.Failed)
        } catch (_: IllegalStateException) {
            answer(invoke, PanelEnding.Failed)
        }
    }

    @ActivityCallback
    fun panelDocumentPicked(
        invoke: Invoke,
        result: ActivityResult,
    ) {
        val uri = result.data?.data
        val isAccepted = result.resultCode == Activity.RESULT_OK
        val isCancelled = result.resultCode == Activity.RESULT_CANCELED
        when (pickedBackup(isAccepted, isCancelled, uri?.scheme)) {
            PickedBackup.Cancelled -> answer(invoke, PanelEnding.Cancelled)
            PickedBackup.Failed -> answer(invoke, PanelEnding.Failed)
            PickedBackup.Ready -> keep(invoke, requireNotNull(uri))
        }
    }

    private fun keep(
        invoke: Invoke,
        uri: Uri,
    ) {
        val context = activity.applicationContext
        val document = ProviderDocument(ResolverAccess(uri, context))
        val pick = { document.picked { DocumentsContract.isDocumentUri(context, uri) && !DocumentsContract.isTreeUri(uri) } }
        PANEL_WORK.execute {
            val ending =
                when (val panel = TimedSteps().run(transferLimit(0), pick)) {
                    null -> {
                        PanelEnding.Failed
                    }

                    PickedPanel.Unknown -> {
                        PanelEnding.PlaceRefused
                    }

                    is PickedPanel.Usable -> {
                        picked.set(panel)
                        PanelEnding.Picked
                    }
                }
            answer(invoke, ending)
        }
    }

    @Command
    fun discardPanelDocument(invoke: Invoke) {
        val panel = picked.getAndSet(null)
        PANEL_WORK.execute {
            panel?.let { TimedSteps().run(transferLimit(0), { it.discard() }) }
            answer(invoke, PanelEnding.Cancelled)
        }
    }

    @Command
    fun savePanel(invoke: Invoke) {
        val token = invoke.parseArgs(ApprovedPanelArgs::class.java).token
        val panel = picked.getAndSet(null) ?: return answer(invoke, PanelEnding.Failed)
        PANEL_WORK.execute {
            val png = previews.png(token)
            val isAwaited = AtomicBoolean(true)
            val permission = SavePermission(isLive = { previews.isLive(token) }, isAwaited = isAwaited::get)
            val ending =
                TimedSteps().run(
                    transferLimit(2L * (png?.size ?: 0)),
                    { savePanel(panel, png, permission) },
                    { late -> if (late == PanelEnding.Saved) panel.undoLate() },
                )
            isAwaited.set(false)
            answer(invoke, ending ?: PanelEnding.Failed)
        }
    }

    @Command
    fun sharePanel(invoke: Invoke) {
        val share = invoke.parseArgs(ApprovedShareArgs::class.java)
        PANEL_WORK.execute {
            val png = previews.png(share.token) ?: return@execute answer(invoke, PanelEnding.Expired)
            when (val staged = sheet.shares.stage(png, share.name)) {
                is StagedShare.Refused -> {
                    answer(invoke, staged.ending)
                }

                is StagedShare.Ready -> {
                    activity.runOnUiThread {
                        answer(invoke, sharePanel(staged.file, { previews.isLive(share.token) }, sheet.shares, sheet::open))
                        PANEL_WORK.execute(sheet::endSharesInTime)
                    }
                }
            }
        }
    }

    @Command
    fun endPanelShares(invoke: Invoke) {
        sheet.endShares { answer(invoke, PanelEnding.Cancelled) }
    }

    private fun answer(
        invoke: Invoke,
        ending: PanelEnding,
    ) {
        invoke.resolve(JSObject().put("status", ending.status))
    }
}
