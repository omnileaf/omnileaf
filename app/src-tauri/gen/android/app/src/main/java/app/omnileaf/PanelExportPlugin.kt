package app.omnileaf

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import app.omnileaf.folderaccess.SystemPickers
import app.omnileaf.folderaccess.transferLimit
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

internal const val PNG_TYPE = "image/png"

/** Where the Save picker starts, since it would otherwise open wherever it was last, which is often a library folder. */
private val PICTURES: Uri =
    DocumentsContract.buildDocumentUri(EXTERNAL_STORAGE, "primary:${Environment.DIRECTORY_PICTURES}")

internal val PANEL_WORK: ExecutorService =
    Executors.newCachedThreadPool { run -> Thread(run, "panel-export").apply { isDaemon = true } }

/** One for the app, since a save the reader was told had failed can outlive the screen that began it. */
private val SAVES = PanelSaves()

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
    lateinit var book: String
}

@TauriPlugin
class PanelExportPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private val previews: PanelPreviews = NativePanelPreviews
    private val picked = AtomicReference<NamedPanel>()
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
                .putExtra(DocumentsContract.EXTRA_INITIAL_URI, PICTURES)
        try {
            startActivityForResult(invoke, picker, "panelDocumentPicked")
            SystemPickers.opened(invoke) { answer(invoke, PanelEnding.Cancelled) }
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
        if (!SystemPickers.answered(invoke)) return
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
        val pick = {
            val panel = document.picked { DocumentsContract.isDocumentUri(context, uri) && !DocumentsContract.isTreeUri(uri) }
            panel to reached { context.contentResolver.listedName(uri) }
        }
        PANEL_WORK.execute {
            val (panel, name) = TimedSteps().run(transferLimit(0), pick) ?: (null to null)
            val ending =
                when (panel) {
                    null -> {
                        PanelEnding.Failed
                    }

                    PickedPanel.Unknown -> {
                        PanelEnding.PlaceRefused
                    }

                    is PickedPanel.Usable -> {
                        picked.set(NamedPanel(panel, name))
                        PanelEnding.Picked
                    }
                }
            answer(invoke, ending)
        }
    }

    @Command
    fun discardPanelDocument(invoke: Invoke) {
        val chosen = picked.getAndSet(null)
        PANEL_WORK.execute {
            chosen?.let { SAVES.discard(it.panel, transferLimit(0)) }
            answer(invoke, PanelEnding.Cancelled)
        }
    }

    @Command
    fun savePanel(invoke: Invoke) {
        val token = invoke.parseArgs(ApprovedPanelArgs::class.java).token
        val chosen = picked.getAndSet(null) ?: return answer(invoke, PanelEnding.Failed)
        PANEL_WORK.execute {
            val png = previews.png(token)
            val limit = transferLimit(2L * (png?.size ?: 0))
            val ending = SAVES.save(chosen.panel, png, limit) { previews.isLive(token) }
            answer(invoke, ending) { if (ending == PanelEnding.Saved) put("file", chosen.file()) }
        }
    }

    @Command
    fun sharePanel(invoke: Invoke) {
        val share = invoke.parseArgs(ApprovedShareArgs::class.java)
        PANEL_WORK.execute {
            val png = previews.png(share.token) ?: return@execute answer(invoke, PanelEnding.Expired)
            when (val staged = png.use { sheet.shares.stage(it, share.name, share.book) }) {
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
    fun leftOverPanelShares(invoke: Invoke) {
        PANEL_WORK.execute {
            val shares = JSArray()
            sheet.shares.leftOver().forEach { share ->
                shares.put(JSObject().put("book", share.book).put("leftMs", share.left.inWholeMilliseconds))
            }
            invoke.resolve(JSObject().put("shares", shares))
        }
    }

    @Command
    fun endPanelShares(invoke: Invoke) {
        sheet.endShares { answer(invoke, PanelEnding.Cancelled) }
    }
}

/** What the reader picked with the name its provider listed it under, or null where it gave none. */
private class NamedPanel(
    val panel: PickedPanel.Usable,
    private val name: String?,
) {
    fun file(): JSObject? = name?.let { JSObject().put("place", panel.document.id).put("name", it) }
}

private fun answer(
    invoke: Invoke,
    ending: PanelEnding,
    more: JSObject.() -> Unit = {},
) {
    invoke.resolve(JSObject().put("status", ending.status).apply(more))
}
