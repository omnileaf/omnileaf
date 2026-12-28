package app.omnileaf

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import androidx.core.net.toUri
import app.omnileaf.folderaccess.SystemPickers
import app.omnileaf.folderaccess.transferLimit
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.time.Duration
import java.time.ZonedDateTime
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val SECONDS_PER_MINUTE = 60
private const val STATUS = "status"
private const val CANCELLED = "cancelled"

/** Finding where the Open picker starts is a single listing, so a few seconds bound a slow provider before the picker opens anyway. */
private const val START_LOOKUP_SECONDS = 5L
private val START_LOOKUP_LIMIT: Duration = Duration.ofSeconds(START_LOOKUP_SECONDS)

/** A thread per transfer or request, apart from the automatic runs' thread, whose run may wait for a restore waiting on a request. */
private val TRANSFERS: ExecutorService =
    Executors.newCachedThreadPool { run -> Thread(run, "backup-transfer").apply { isDaemon = true } }

/** One for the whole app, so a fetch can still be cancelled once the activity it began in has gone. */
private val FETCHES = BackupFetches()

/** One for the whole app, so a stalled save is still known of once the activity it began in has gone. */
private val SAVES = BackupSaves()

@InvokeArg
class BackupRequestArgs {
    lateinit var request: String
}

@InvokeArg
class SaveCopyArgs {
    lateinit var path: String
    lateinit var name: String
    lateinit var progress: Channel
}

@InvokeArg
class ChooseBackupArgs {
    lateinit var path: String
    var limit: Long = 0
    var startTree: String? = null
    var startsInChosen: Boolean = false
    lateinit var progress: Channel
}

@InvokeArg
class ReadBackupArgs {
    lateinit var tree: String
    var isChosen: Boolean = false
    lateinit var file: String
    lateinit var path: String
    var limit: Long = 0
    lateinit var progress: Channel
}

@InvokeArg
class CancelFetchArgs {
    lateinit var path: String
}

@TauriPlugin
class BackupsPlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private val backups = BackgroundBackups.of(activity)
    private val documents = BackupDocuments(activity.applicationContext.contentResolver, DocumentFiles(activity.applicationContext))
    private val providers = BackupProviders(activity)

    @Command
    fun syncJob(invoke: Invoke) {
        backups.syncJob()
        invoke.resolve()
    }

    @Command
    fun backUpIfDue(invoke: Invoke) {
        backups.backUpSoon()
        invoke.resolve()
    }

    @Command
    fun making(invoke: Invoke) {
        val now = ZonedDateTime.now()
        invoke.resolve(
            JSObject()
                .put("madeAtMs", now.toInstant().toEpochMilli())
                .put("utcOffsetMinutes", now.offset.totalSeconds / SECONDS_PER_MINUTE)
                .put("device", Build.MODEL),
        )
    }

    @Command
    fun answer(invoke: Invoke) {
        val args = invoke.parseArgs(BackupRequestArgs::class.java)
        TRANSFERS.execute { invoke.resolve(JSObject().put("reply", backups.answer(args.request))) }
    }

    @Command
    fun saveCopy(invoke: Invoke) {
        val args = invoke.parseArgs(SaveCopyArgs::class.java)
        val picker =
            Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(BACKUP_TYPE)
                .putExtra(Intent.EXTRA_TITLE, args.name)
        launch(invoke, picker, "copySaved")
    }

    @ActivityCallback
    fun copySaved(
        invoke: Invoke,
        result: ActivityResult,
    ) {
        if (!SystemPickers.answered(invoke)) return
        val args = invoke.parseArgs(SaveCopyArgs::class.java)
        val document = result.data?.data
        when (picked(result, document)) {
            PickedBackup.Cancelled -> {
                resolve(invoke, CANCELLED)
            }

            PickedBackup.Failed -> {
                resolve(invoke, BackupTransfer.Failed.status)
            }

            PickedBackup.Ready -> {
                args.progress.tell(0, null)
                TRANSFERS.execute {
                    val saved = requireNotNull(document)
                    val staged = File(args.path)
                    val picked = ProviderBackup(saved, activity.applicationContext)
                    when (val ending = SAVES.save(picked, transferLimit(2 * staged.length()), staged::inputStream)) {
                        BackupEnding.Saved -> {
                            val place = providers.placeOf(saved)
                            invoke.resolve(
                                JSObject().put(STATUS, ending.status).put("provider", place.provider).put("folder", place.folder),
                            )
                        }

                        BackupEnding.NameTaken, BackupEnding.PlaceRefused, BackupEnding.Failed -> {
                            resolve(invoke, ending.status)
                        }
                    }
                }
            }
        }
    }

    @Command
    fun chooseBackup(invoke: Invoke) {
        val args = invoke.parseArgs(ChooseBackupArgs::class.java)
        TRANSFERS.execute {
            val start =
                args.startTree?.let { tree ->
                    TimedSteps().run(START_LOOKUP_LIMIT, { reached { documents.start(BackupTree(tree.toUri(), args.startsInChosen)) } })
                }
            val picker =
                Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
            start?.let { picker.putExtra(DocumentsContract.EXTRA_INITIAL_URI, it) }
            activity.runOnUiThread { launch(invoke, picker, "backupChosen") }
        }
    }

    @ActivityCallback
    fun backupChosen(
        invoke: Invoke,
        result: ActivityResult,
    ) {
        if (!SystemPickers.answered(invoke)) return
        val args = invoke.parseArgs(ChooseBackupArgs::class.java)
        val document = result.data?.data
        when (picked(result, document)) {
            PickedBackup.Cancelled -> {
                resolve(invoke, CANCELLED)
            }

            PickedBackup.Failed -> {
                resolve(invoke, BackupTransfer.Failed.status)
            }

            PickedBackup.Ready -> {
                val fetch = FETCHES.begin(args.path)
                TRANSFERS.execute {
                    val chosen = requireNotNull(document)
                    resolve(invoke, fetch.run { providers.copy(chosen, args.limit, File(args.path), args.progress::tell) }.status)
                }
            }
        }
    }

    @Command
    fun readBackup(invoke: Invoke) {
        val args = invoke.parseArgs(ReadBackupArgs::class.java)
        val fetch = FETCHES.begin(args.path)
        TRANSFERS.execute {
            val folder = BackupTree(args.tree.toUri(), args.isChosen)
            val transfer =
                fetch.run {
                    val document = TimedSteps().run(transferLimit(0), { reached { documents.file(folder, args.file) } })
                    document?.let { providers.copy(it, args.limit, File(args.path), args.progress::tell) } ?: BackupTransfer.Failed
                }
            resolve(invoke, transfer.status)
        }
    }

    /** Commands arrive in the order they were asked, so the fetch this names has always begun, or has ended. */
    @Command
    fun cancelFetch(invoke: Invoke) {
        FETCHES.cancel(invoke.parseArgs(CancelFetchArgs::class.java).path)
        invoke.resolve()
    }
}

/** A missing picker or a gone activity chooses nothing, which the app hears as a picker it could not reach. */
private fun Plugin.launch(
    invoke: Invoke,
    picker: Intent,
    callback: String,
) {
    try {
        startActivityForResult(invoke, picker, callback)
        SystemPickers.opened(invoke) { resolve(invoke, CANCELLED) }
    } catch (_: ActivityNotFoundException) {
        invoke.reject("No document picker is available.")
    } catch (_: IllegalStateException) {
        invoke.reject("The document picker could not be opened.")
    }
}

private fun picked(
    result: ActivityResult,
    document: Uri?,
): PickedBackup = pickedBackup(result.resultCode == Activity.RESULT_OK, result.resultCode == Activity.RESULT_CANCELED, document?.scheme)

private fun Channel.tell(
    bytes: Long,
    listed: Long?,
) {
    sendObject(mapOf("bytes" to bytes, "listedBytes" to listed))
}

private fun resolve(
    invoke: Invoke,
    status: String,
) {
    invoke.resolve(JSObject().put(STATUS, status))
}
