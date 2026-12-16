package app.omnileaf

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager
import java.io.IOException

@InvokeArg
class SaveDownloadArgs {
    lateinit var name: String
    lateinit var text: String
    var screenshotId: String? = null
    var report: String? = null
}

@InvokeArg
class ReportFrameArgs {
    lateinit var id: String
    var report: String? = null
}

private val REPORT_FRAME_ID = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

@TauriPlugin
class ReportDownloadsPlugin(
    activity: Activity,
) : Plugin(activity) {
    private val writer = MediaStoreDownloads(activity.applicationContext.contentResolver)

    @Command
    fun saveToDownloads(invoke: Invoke) {
        val args = invoke.parseArgs(SaveDownloadArgs::class.java)
        if (!runReportWork { saveReport(invoke, args) }) {
            invoke.reject("another report is being prepared")
        }
    }

    private fun saveReport(
        invoke: Invoke,
        args: SaveDownloadArgs,
    ) {
        val result =
            runCatching {
                val screenshot =
                    args.screenshotId?.let { id ->
                        val frame = ReportFrame(id, args.report ?: throw IOException("no report for this screenshot"))
                        val activity = PluginManager.activity as? MainActivity
                        activity?.reportScreenshots?.read(frame) ?: throw IOException("the report screenshot is no longer available")
                    }
                saveToDownloads(writer, args.name, args.text, screenshot)
            }
        result.fold(
            onSuccess = { invoke.resolve(JSObject().put("name", it)) },
            onFailure = { invoke.reject(it.message ?: "save to Downloads") },
        )
    }

    @Command
    fun captureReportFrame(invoke: Invoke) {
        val args = invoke.parseArgs(ReportFrameArgs::class.java)
        val report = args.report
        if (report == null || !REPORT_FRAME_ID.matches(args.id)) return invoke.reject("invalid report screenshot frame")
        val activity = PluginManager.activity as? MainActivity ?: return invoke.reject("no activity is showing the app")
        val frame = ReportFrame(args.id, report)
        activity.runOnUiThread {
            val screenshots = activity.reportScreenshots
            screenshots.begin(frame)
            activity.captureReportFrame(frame) { encoded ->
                if (encoded == null || !screenshots.keep(frame, encoded.png)) {
                    screenshots.discard(frame.id)
                    invoke.reject("the masked report could not be captured")
                } else {
                    invoke.resolve(JSObject().put("png", encoded.preview))
                }
            }
        }
    }

    @Command
    fun discardReportFrame(invoke: Invoke) {
        val args = invoke.parseArgs(ReportFrameArgs::class.java)
        val activity = PluginManager.activity as? MainActivity
        activity?.reportScreenshots?.discard(args.id)
        invoke.resolve()
    }

    @Command
    fun showDownloads(invoke: Invoke) {
        val shownActivity = PluginManager.activity ?: return invoke.reject("no activity is showing the app")
        try {
            showDownloads(ShownActivityViews(shownActivity))
            invoke.resolve()
        } catch (failure: IOException) {
            invoke.reject(failure.message ?: "show Downloads")
        }
    }
}

private class ShownActivityViews(
    private val activity: Activity,
) : ViewStarter {
    override fun start(action: String): Boolean =
        try {
            activity.startActivity(Intent(action))
            true
        } catch (expected: ActivityNotFoundException) {
            false
        }
}
