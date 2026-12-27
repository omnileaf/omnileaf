package app.omnileaf.folderaccess

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import android.os.Parcel
import android.os.ParcelFileDescriptor
import android.os.RemoteException
import android.os.SystemClock
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration.Companion.seconds

private val STARTING_BOUND = 15.seconds

/** Opening a book closes and opens its file a few times, which should not start a process each time. */
internal val HELPER_REST = 30.seconds

internal class HelperEnded(
    cause: Exception? = null,
) : Exception("the process that reads documents ended", cause)

/** A process that reads and writes documents for this one, named by the numbers of their descriptors here. */
internal interface DocumentHelper {
    val hasEnded: Boolean

    suspend fun serve(
        document: Int,
        answers: Int,
        work: HelperWork,
    )

    fun end()
}

/** Keeps one helper for each app whose files are read, so a read one app never answers holds up the files of no other. */
internal class DocumentHelpers(
    private val scope: CoroutineScope,
    private val start: () -> DocumentHelper,
) {
    private class Kept(
        val helper: DocumentHelper,
        var ending: Job? = null,
    )

    private val kept = mutableMapOf<String, Kept>()

    suspend fun serve(
        app: String,
        document: Int,
        answers: Int,
        work: HelperWork = HelperWork.READ,
    ) {
        try {
            helperOf(app).serve(document, answers, work)
        } catch (_: HelperEnded) {
            helperOf(app).serve(document, answers, work)
        }
    }

    fun dismiss(app: String) {
        synchronized(kept) {
            val dismissed = kept[app] ?: return
            dismissed.ending?.cancel()
            dismissed.ending =
                scope.launch {
                    delay(HELPER_REST)
                    synchronized(kept) {
                        if (isActive) {
                            kept.remove(app)
                            dismissed.helper.end()
                        }
                    }
                }
        }
    }

    fun end(app: String) {
        synchronized(kept) {
            val ended = kept.remove(app) ?: return
            ended.ending?.cancel()
            ended.helper.end()
        }
    }

    private fun helperOf(app: String): DocumentHelper =
        synchronized(kept) {
            val current = kept[app]
            current?.ending?.cancel()
            if (current != null && !current.helper.hasEnded) return current.helper
            current?.helper?.end()
            start().also { kept[app] = Kept(it) }
        }
}

/**
 * An isolated process under a name of its own, since Android starts no second process of the same name while one with a
 * stuck read has yet to end, even after the app itself was started again.
 */
internal class IsolatedHelper(
    private val context: Context,
) : DocumentHelper,
    ServiceConnection {
    private val connected = CompletableDeferred<IBinder>()
    private val ended = AtomicBoolean(false)

    override val hasEnded: Boolean
        get() = ended.get()

    fun start(): IsolatedHelper {
        val name = "reads${SystemClock.elapsedRealtimeNanos()}"
        val service = Intent(context, DocumentReads::class.java)
        if (!context.bindIsolatedService(service, Context.BIND_AUTO_CREATE, name, Runnable::run, this)) end()
        return this
    }

    override suspend fun serve(
        document: Int,
        answers: Int,
        work: HelperWork,
    ) {
        val helper = withTimeoutOrNull(STARTING_BOUND) { connected.await() }
        if (helper == null) {
            end()
            throw CallTimedOut(STARTING_BOUND)
        }
        val files = Parcel.obtain()
        try {
            for (descriptor in listOf(document, answers)) {
                ParcelFileDescriptor.fromFd(descriptor).use { files.writeFileDescriptor(it.fileDescriptor) }
            }
            helper.transact(work.code, files, null, IBinder.FLAG_ONEWAY)
        } catch (error: RemoteException) {
            end()
            throw HelperEnded(error)
        } finally {
            files.recycle()
        }
    }

    /** Android starts a bound process that died again, under the same name, until it is unbound. */
    override fun end() {
        if (!ended.compareAndSet(false, true)) return
        connected.completeExceptionally(HelperEnded())
        context.unbindService(this)
    }

    override fun onServiceConnected(
        name: ComponentName?,
        service: IBinder,
    ) {
        connected.complete(service)
    }

    override fun onServiceDisconnected(name: ComponentName?) = end()

    override fun onBindingDied(name: ComponentName?) = end()

    override fun onNullBinding(name: ComponentName?) = end()
}
