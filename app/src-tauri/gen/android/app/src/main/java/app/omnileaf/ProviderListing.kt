package app.omnileaf

import android.content.ContentResolver
import android.database.ContentObserver
import android.database.Cursor
import android.provider.DocumentsContract
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** The longest one wait lasts before the provider is asked again, since it may tell of more just before anyone listens. */
private const val ASK_AGAIN_SECONDS = 5L
private val ASK_AGAIN_AFTER: Duration = Duration.ofSeconds(ASK_AGAIN_SECONDS)

/** One answer of a documents provider asked to list a folder. */
internal interface ProviderListing<out T> : AutoCloseable {
    val isLoading: Boolean
    val error: String?

    fun read(): T

    /** Waits until the provider tells of more, or [limit] has passed. */
    fun awaitMore(limit: Duration)
}

/** Fails when the provider cannot load the whole folder within [limit], since a listing cut short reads as if files were gone. */
internal fun <T> wholeListing(
    limit: Duration,
    list: () -> ProviderListing<T>,
): T {
    val end = System.nanoTime() + limit.toNanos()
    while (true) {
        list().use { listing ->
            check(listing.error == null) { "the documents provider failed to list a folder: ${listing.error}" }
            if (!listing.isLoading) return listing.read()
            val left = Duration.ofNanos(end - System.nanoTime())
            check(left > Duration.ZERO) { "the documents provider is still loading a folder" }
            listing.awaitMore(minOf(left, ASK_AGAIN_AFTER))
        }
    }
}

/** A provider tells in the cursor's extras that it is still loading a listing or failed to, beside whatever rows it has. */
internal class CursorListing<T>(
    private val resolver: ContentResolver,
    private val cursor: Cursor,
    private val rows: (Cursor) -> T,
) : ProviderListing<T> {
    override val isLoading: Boolean get() = cursor.extras.getBoolean(DocumentsContract.EXTRA_LOADING, false)
    override val error: String? get() = cursor.extras.getString(DocumentsContract.EXTRA_ERROR)

    override fun read(): T = rows(cursor)

    override fun awaitMore(limit: Duration) {
        val changed = CountDownLatch(1)
        val observer =
            object : ContentObserver(null) {
                override fun onChange(selfChange: Boolean) = changed.countDown()
            }
        cursor.notificationUri?.let { resolver.registerContentObserver(it, true, observer) }
        try {
            changed.await(limit.toNanos(), TimeUnit.NANOSECONDS)
        } finally {
            resolver.unregisterContentObserver(observer)
        }
    }

    override fun close() = cursor.close()
}
