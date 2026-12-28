package app.omnileaf.folderaccess

import android.net.Uri
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import androidx.core.net.toUri
import app.tauri.plugin.JSObject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** A cloud provider may fetch a folder's listing over the network before it answers. */
internal val LISTING_BOUND = 15.seconds

/** A provider answers for one document from what it holds, so a slow answer is given up on before it holds a book back. */
private val DESCRIBING_BOUND = 1.seconds

/** A cloud provider may download the whole document before it hands over a descriptor. */
internal val OPENING_BOUND = 30.seconds

/**
 * A cloud provider may reach its server before it deletes a document, and a call still running when the bound elapses
 * can finish afterwards, because `deleteDocument` takes no cancellation signal.
 */
private val DELETING_BOUND = 20.seconds

/**
 * Answers a scan's calls on the thread that asks, since they come eight at once and the queue to Android's main thread
 * holds eight, which stops the app for good once the main thread has to add to it itself. How a tree stands is answered
 * there too, since the library's first page asks for it while the main thread is still busy drawing that page.
 */
internal class FolderCalls(
    private val trees: DocumentTrees,
    private val standings: TreeStandings,
    private val helpers: DocumentHelpers,
    private val scope: CoroutineScope,
) {
    /** Hands this to the Rust side, which finds the entry and `answer` by their names. */
    external fun serve()

    /** The Rust side waits for this reply, so even an exception nobody expected must become one. */
    @Suppress("TooGenericExceptionCaught")
    fun answer(
        command: String,
        request: String,
    ): String {
        val reply = JSONObject()
        try {
            val answered = runBlocking { run(command, JSONObject(request)) }
            reply.put("answer", answered ?: JSONObject.NULL)
        } catch (error: Exception) {
            val refusal = refusalOf(error)
            reply.put("refused", JSONObject().put("message", refusal.message).put("code", refusal.code))
        }
        return reply.toString()
    }

    private suspend fun run(
        command: String,
        request: JSONObject,
    ): JSObject? {
        when (command) {
            "serveDocument" -> helpers.serve(request.getString("app"), request.getInt("document"), request.getInt("answers"))
            "dismissHelper" -> helpers.dismiss(request.getString("app"))
            else -> return runInTree(command, request)
        }
        return null
    }

    private suspend fun runInTree(
        command: String,
        request: JSONObject,
    ): JSObject? {
        val tree = request.getString("tree").toUri()
        val document = if (request.isNull("document")) null else request.getString("document")
        val isPlaced = request.optBoolean("place")
        return when (command) {
            "listDocuments" -> {
                if (document != null && request.optBoolean("itself")) {
                    return scope.withinBound(DESCRIBING_BOUND) { signal -> trees.describeDocument(tree, document, signal) }
                }
                val names = if (isPlaced && document != null) placeOf(tree, document) else null
                scope.withinBound(LISTING_BOUND) { signal -> trees.children(tree, document, signal) }.put("names", names)
            }

            "openDocument" -> {
                val opening = requireNotNull(document) { "open a document without naming it" }
                val names = if (isPlaced) placeOf(tree, opening) else null
                val descriptor =
                    scope.withinBound(OPENING_BOUND, discard = ParcelFileDescriptor::close) { signal ->
                        trees.open(tree, opening, signal)
                    }
                handOver(descriptor).put("names", names)
            }

            "deleteDocument" -> {
                val deleting = requireNotNull(document) { "delete a document without naming it" }
                scope.withinBound(DELETING_BOUND) { _ -> trees.delete(tree, deleting) }
                null
            }

            "treeStanding" -> {
                val isThere = isThere { scope.withinBound(DESCRIBING_BOUND) { signal -> standings.checkTop(tree, signal) } }
                standings.of(tree).put("isThere", isThere)
            }

            else -> {
                throw IllegalArgumentException("no folder call is named $command")
            }
        }
    }

    private suspend fun placeOf(
        tree: Uri,
        document: String,
    ) = scope.withinBound(LISTING_BOUND) { signal -> trees.place(tree, document, signal) }.optJSONArray("names")
}

internal suspend fun <T : Any> CoroutineScope.withinBound(
    bound: Duration,
    discard: (T) -> Unit = {},
    run: suspend (CancellationSignal) -> T,
): T {
    val signal = CancellationSignal()
    return ProviderCall(run = { run(signal) }, cancel = signal::cancel, discard = discard).within(bound, this)
}

/** `detachFd` gives up the descriptor without closing it, so the Rust side that reads the reply owns it. */
internal fun handOver(descriptor: ParcelFileDescriptor): JSObject = JSObject().put("fd", descriptor.detachFd())
