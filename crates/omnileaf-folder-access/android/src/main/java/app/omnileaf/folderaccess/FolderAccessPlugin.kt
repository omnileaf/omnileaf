package app.omnileaf.folderaccess

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import androidx.core.net.toUri
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

private const val FOLDER_PICKED = "folderPicked"

/** A cloud provider may fetch a folder's listing over the network before it answers. */
private val LISTING_BOUND = 15.seconds

/** A provider answers for one document from what it holds, so a slow answer is given up on before it holds a book back. */
private val DESCRIBING_BOUND = 1.seconds

/** A cloud provider may download the whole document before it hands over a descriptor. */
private val OPENING_BOUND = 30.seconds

/**
 * A cloud provider may reach its server before it deletes a document, and a call still running when the bound elapses
 * can finish afterwards, because `deleteDocument` takes no cancellation signal.
 */
private val DELETING_BOUND = 20.seconds

@InvokeArg
public class DocumentArgs {
    public lateinit var tree: String
    public var document: String? = null
    public var place: Boolean = false
    public var itself: Boolean = false
}

@InvokeArg
public class PickArgs {
    public var near: String? = null
    public var linkedBefore: LinkedBeforeArgs? = null
}

@InvokeArg
public class LinkedBeforeArgs {
    public lateinit var name: String
    public lateinit var place: String
}

@InvokeArg
public class HandedArgs {
    public lateinit var uri: String
}

@InvokeArg
public class GrantArgs {
    public lateinit var uri: String
}

@TauriPlugin
public class FolderAccessPlugin
    @JvmOverloads
    constructor(
        activity: Activity,
        dispatcher: CoroutineDispatcher = Dispatchers.IO,
    ) : Plugin(activity) {
        private val scope = CoroutineScope(SupervisorJob() + dispatcher)
        private val host = activity
        private val grants = TreeGrants(activity.contentResolver)
        private val trees = DocumentTrees(activity, grants)
        private val handedDocuments = HandedDocuments(activity)
        private var isPicking = false

        @Command
        public fun pickFolder(invoke: Invoke) {
            if (isPicking) {
                return invoke.reject("The folder picker is already open.")
            }
            val asked = invoke.parseArgs(PickArgs::class.java)
            isPicking = true
            try {
                startActivityForResult(invoke, folderPickerIntent(host.startOf(asked)), FOLDER_PICKED)
            } catch (error: ActivityNotFoundException) {
                isPicking = false
                rejectPicker(invoke, error)
            } catch (error: IllegalStateException) {
                isPicking = false
                rejectPicker(invoke, error)
            }
        }

        @ActivityCallback
        public fun folderPicked(
            invoke: Invoke,
            result: ActivityResult,
        ) {
            isPicking = false
            val tree = result.data?.data
            if (result.resultCode != Activity.RESULT_OK || tree == null) {
                return invoke.resolve()
            }
            scope.answer(invoke) {
                val described = scope.withinBound(LISTING_BOUND) { signal -> trees.describe(tree, signal) }
                grants.keep(tree)
                described
            }
        }

        @Command
        public fun listDocuments(invoke: Invoke) {
            val args = invoke.parseArgs(DocumentArgs::class.java)
            scope.answer(invoke) {
                val folder = args.document
                if (args.itself && folder != null) {
                    return@answer scope.withinBound(DESCRIBING_BOUND) { signal ->
                        trees.describeDocument(args.tree.toUri(), folder, signal)
                    }
                }
                val names =
                    if (args.place && folder != null) {
                        scope
                            .withinBound(LISTING_BOUND) { signal -> trees.place(args.tree.toUri(), folder, signal) }
                            .optJSONArray("names")
                    } else {
                        null
                    }
                val listing =
                    scope.withinBound(LISTING_BOUND) { signal -> trees.children(args.tree.toUri(), folder, signal) }
                if (names != null) {
                    listing.put("names", names)
                }
                listing
            }
        }

        @Command
        public fun openDocument(invoke: Invoke) {
            val args = invoke.parseArgs(DocumentArgs::class.java)
            val document = requireNotNull(args.document) { "open a document without naming it" }
            scope.answer(invoke) {
                val names =
                    if (args.place) {
                        scope
                            .withinBound(LISTING_BOUND) { signal -> trees.place(args.tree.toUri(), document, signal) }
                            .optJSONArray("names")
                    } else {
                        null
                    }
                val descriptor =
                    scope.withinBound(OPENING_BOUND, discard = ParcelFileDescriptor::close) { signal ->
                        trees.open(args.tree.toUri(), document, signal)
                    }
                val reply = handOver(descriptor)
                if (names != null) {
                    reply.put("names", names)
                }
                reply
            }
        }

        @Command
        public fun openHandedDocument(invoke: Invoke) {
            val args = invoke.parseArgs(HandedArgs::class.java)
            scope.answer(invoke) {
                val handed =
                    scope.withinBound(OPENING_BOUND, discard = { it.descriptor.close() }) { signal ->
                        handedDocuments.open(args.uri.toUri(), signal)
                    }
                handOver(handed.descriptor).put("name", handed.name)
            }
        }

        @Command
        public fun deleteDocument(invoke: Invoke) {
            val args = invoke.parseArgs(DocumentArgs::class.java)
            val document = requireNotNull(args.document) { "delete a document without naming it" }
            scope.answer(invoke) {
                scope.withinBound(DELETING_BOUND) { _ -> trees.delete(args.tree.toUri(), document) }
                null
            }
        }

        @Command
        public fun showFolder(invoke: Invoke) {
            val args = invoke.parseArgs(DocumentArgs::class.java)
            val tree = args.tree.toUri()
            scope.answer(invoke) {
                scope.withinBound(LISTING_BOUND) { signal -> checkTreeTop(host.contentResolver, tree, signal) }
                host.startActivity(folderViewIntent(tree, args.document))
                null
            }
        }

        @Command
        public fun persistedGrants(invoke: Invoke) {
            scope.answer(invoke) { grants.all() }
        }

        @Command
        public fun releaseGrant(invoke: Invoke) {
            val args = invoke.parseArgs(GrantArgs::class.java)
            scope.answer(invoke) {
                grants.release(args.uri.toUri())
                null
            }
        }

        @Command
        public fun treeStanding(invoke: Invoke) {
            val args = invoke.parseArgs(GrantArgs::class.java)
            scope.answer(invoke) {
                val tree = args.uri.toUri()
                val address = requireNotNull(treeAddressOf(tree)) { "ask after an address that is no tree" }
                val volumes = host.getSystemService(StorageManager::class.java).volumes()
                JSObject()
                    .put("isVolumeMounted", volumes.isMounted(volumeIdOf(address)))
                    .put("isGranted", grants.canRead(tree))
            }
        }
    }

/** Tauri's Rust side blocks until the plugin answers, so even an exception nobody expected must answer it. */
@Suppress("TooGenericExceptionCaught")
private fun CoroutineScope.answer(
    invoke: Invoke,
    work: suspend () -> JSObject?,
) {
    launch {
        try {
            val reply = work()
            if (reply == null) invoke.resolve() else invoke.resolve(reply)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            val refusal = refusalOf(error)
            invoke.reject(refusal.message, refusal.code)
        }
    }
}

private suspend fun <T : Any> CoroutineScope.withinBound(
    bound: Duration,
    discard: (T) -> Unit = {},
    run: suspend (CancellationSignal) -> T,
): T {
    val signal = CancellationSignal()
    return ProviderCall(run = { run(signal) }, cancel = signal::cancel, discard = discard).within(bound, this)
}

private fun rejectPicker(
    invoke: Invoke,
    error: RuntimeException,
) {
    invoke.reject(error.message ?: error.toString())
}

private fun Activity.startOf(asked: PickArgs): DocumentAddress =
    pickerStart(asked.near?.toUri()?.let(::treeAddressOf)) {
        asked.linkedBefore?.let { oldPlaceStart(it.name, it.place, getSystemService(StorageManager::class.java).knownVolumes(this)) }
    }

/**
 * A picker grants a tree only the access its intent asks for, so it is asked for write access beside read, and it opens
 * inside the folder it is given.
 */
private fun folderPickerIntent(start: DocumentAddress): Intent =
    Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        .addFlags(READ_WRITE_GRANT)
        .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(start.authority, start.documentId))

private fun treeAddressOf(tree: Uri): DocumentAddress? {
    val authority = tree.authority ?: return null
    val id = runCatching { DocumentsContract.getTreeDocumentId(tree) }.getOrNull() ?: return null
    return DocumentAddress(authority, id)
}

/** The Files app opens a folder when it is handed the folder's document address with the directory type. */
private fun folderViewIntent(
    tree: Uri,
    folder: String?,
): Intent {
    val id = folder ?: DocumentsContract.getTreeDocumentId(tree)
    return Intent(Intent.ACTION_VIEW)
        .setDataAndType(DocumentsContract.buildDocumentUriUsingTree(tree, id), DocumentsContract.Document.MIME_TYPE_DIR)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
}

/** `detachFd` gives up the descriptor without closing it, so the Rust side that reads the reply owns it. */
private fun handOver(descriptor: ParcelFileDescriptor): JSObject = JSObject().put("fd", descriptor.detachFd())
