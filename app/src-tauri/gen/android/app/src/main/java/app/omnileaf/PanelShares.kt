package app.omnileaf

import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.UUID
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/** Long enough to choose an app and write a message in it before that app reads the picture. */
internal val SHARE_LIFETIME = 5.minutes
private const val SHARES_AT_ONCE = 8

internal sealed interface StagedShare {
    data class Ready(
        val file: File,
    ) : StagedShare

    data class Refused(
        val ending: PanelEnding,
    ) : StagedShare
}

/** A share an earlier process of the app made, with what it kept of the book, if that is still there. */
internal data class LeftOverShare(
    val book: String?,
    val left: Duration,
)

/** One lock for the whole process, because the lock screen and the reader each hold shares of their own over the same folder. */
private val SHARES_LOCK = Any()

/** What is kept of each share's book, outside the folder that links open. */
internal class SharedBooks(
    private val root: File,
) {
    fun keep(
        share: String,
        book: String,
    ) {
        if (!root.isDirectory && !root.mkdirs()) throw IOException("make the folder of the shared books")
        File(root, share).writeText(book)
    }

    fun of(share: String): String? =
        try {
            File(root, share).readText()
        } catch (_: IOException) {
            null
        }

    fun forget(share: String) {
        File(root, share).delete()
    }

    fun forgetAllBut(open: Set<String>) {
        root
            .list()
            .orEmpty()
            .filterNot(open::contains)
            .forEach(::forget)
    }
}

/** One file per share, each in a folder of its own stamped with [now], the time since the phone started, its sleep included. */
internal class PanelShares(
    private val root: File,
    private val books: SharedBooks,
    private val now: () -> Long,
    private val revoke: (File) -> Unit,
) {
    fun stage(
        png: PanelPng,
        name: String,
        book: String,
    ): StagedShare =
        synchronized(SHARES_LOCK) {
            prune()
            if (folders.size < SHARES_AT_ONCE) write(png, name, book) else StagedShare.Refused(PanelEnding.TooManyShares)
        }

    private fun write(
        png: PanelPng,
        name: String,
        book: String,
    ): StagedShare {
        val folder = File(root, UUID.randomUUID().toString())
        val file = File(folder, name)
        return try {
            if (!folder.mkdirs()) throw IOException("make the folder of a share")
            books.keep(folder.name, book)
            file.outputStream().use { png.inputStream().copyTo(it) }
            if (!folder.setLastModified(now())) throw IOException("stamp the folder of a share")
            StagedShare.Ready(file)
        } catch (_: IOException) {
            folder.deleteRecursively()
            books.forget(folder.name)
            StagedShare.Refused(PanelEnding.Failed)
        }
    }

    fun remove(file: File) {
        synchronized(SHARES_LOCK) { file.parentFile?.let(::end) }
    }

    private fun end(share: File) {
        share.listFiles().orEmpty().forEach(revoke)
        share.deleteRecursively()
        books.forget(share.name)
    }

    /** Ends every share before its time; an app that already opened one keeps what it has read, which nothing can recall. */
    fun endAll() {
        synchronized(SHARES_LOCK) {
            folders.forEach(::end)
        }
    }

    fun leftOver(): List<LeftOverShare> =
        synchronized(SHARES_LOCK) {
            prune()
            folders.map { LeftOverShare(books.of(it.name), left(it)) }
        }

    /** Runs [open] only while the app is unlocked and the share a link names has time left, whether or not its file was removed yet. */
    fun <T> whileShared(
        path: List<String>,
        isAppLocked: Boolean,
        open: () -> T,
    ): T {
        val share = folders.firstOrNull { it.name in path }
        if (isAppLocked || share == null || !left(share).isPositive()) throw FileNotFoundException("the share has ended")
        return open()
    }

    /** Removes every share past its lifetime, then asks to be woken when the next one ends, however early or late this ran. */
    fun endInTime(wakeIn: (Duration) -> Unit) {
        synchronized(SHARES_LOCK) { prune() }.minOrNull()?.let(wakeIn)
    }

    private fun prune(): List<Duration> {
        val left =
            folders.mapNotNull { folder ->
                val left = left(folder)
                if (!left.isPositive()) end(folder)
                left.takeIf { it.isPositive() }
            }
        books.forgetAllBut(folders.map { it.name }.toSet())
        return left
    }

    /** A stamp later than now is from before the phone restarted, which ended every link given out. */
    private fun left(folder: File): Duration {
        val age = (now() - folder.lastModified()).milliseconds
        return if (age.isNegative()) Duration.ZERO else SHARE_LIFETIME - age
    }

    private val folders: List<File>
        get() = root.listFiles().orEmpty().toList()
}

/** Opens the share sheet only while the preview may still leave, and removes the file when no sheet opened. */
internal fun sharePanel(
    file: File,
    mayLeave: () -> Boolean,
    shares: PanelShares,
    openSheet: (File) -> Boolean,
): PanelEnding {
    val ending =
        when {
            !mayLeave() -> PanelEnding.Expired
            openSheet(file) -> PanelEnding.Shared
            else -> PanelEnding.Failed
        }
    if (ending != PanelEnding.Shared) shares.remove(file)
    return ending
}
