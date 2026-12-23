package app.omnileaf

import java.io.InputStream
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference

internal enum class BackupEnding(
    val status: String,
) {
    Saved("saved"),
    NameTaken("nameTaken"),
    PlaceRefused("placeRefused"),
    Failed("failed"),
}

/** A document the reader picked for a backup, which may be an older backup they agreed to replace. */
internal interface BackupDocument : PickedDocument {
    val id: String

    /** The size the provider gives the document, or null where it gives none or two that differ. */
    fun size(): Long?

    /** Makes an empty document in the same folder. */
    fun makeBeside(): Beside

    /** Gives a document made beside another that one's name once it is free, and leaves it as it is where that fails. */
    fun takeName()
}

/** What came of making a document beside another. */
internal sealed interface Beside {
    data class Made(
        val document: BackupDocument,
    ) : Beside

    /** The app may make no file there, or the provider cannot vouch for what it stores. */
    data object Refused : Beside

    /** The storage is full or gone, or the provider failed, none of which another name helps. */
    data object Failed : Beside
}

/** Only a provider that says it forbids or never makes documents there refuses the place. */
@Suppress("TooGenericExceptionCaught")
internal fun beside(make: () -> BackupDocument?): Beside =
    try {
        make()?.let(Beside::Made) ?: Beside.Failed
    } catch (_: SecurityException) {
        Beside.Refused
    } catch (_: UnsupportedOperationException) {
        Beside.Refused
    } catch (_: Exception) {
        Beside.Failed
    }

/** Whether a save is still waited for, settled once: either the reader is told it failed, or its backup is kept. */
internal class SaveTurn {
    private enum class Settled { Kept, GivenUp }

    private val settled = AtomicReference<Settled?>()

    fun isAwaited(): Boolean = settled.get() != Settled.GivenUp

    fun keep(): Boolean = settled.compareAndSet(null, Settled.Kept)

    fun giveUp(): Boolean = settled.compareAndSet(null, Settled.GivenUp)
}

/** Saves backups so that a document holding something is only ever deleted once a verified backup stands beside it. */
internal class BackupSaves(
    private val steps: TimedSteps = TimedSteps(),
) {
    /** The documents a save may still write to or delete, a stalled one the reader was told had failed included. */
    private val underWay: MutableSet<String> = ConcurrentHashMap.newKeySet()

    fun save(
        document: BackupDocument,
        limit: Duration,
        source: () -> InputStream?,
    ): BackupEnding {
        val turn = SaveTurn()
        val ending = steps.run(limit, { alone(document) { save(document, source, turn) } })
        return ending ?: if (turn.giveUp()) BackupEnding.Failed else BackupEnding.Saved
    }

    private fun alone(
        document: BackupDocument,
        step: () -> BackupEnding,
    ): BackupEnding {
        if (!underWay.add(document.id)) return BackupEnding.Failed
        return try {
            step()
        } finally {
            underWay.remove(document.id)
        }
    }

    private fun save(
        document: BackupDocument,
        source: () -> InputStream?,
        turn: SaveTurn,
    ): BackupEnding =
        when (document.content()) {
            DocumentContent.NOTHING -> if (write(document, source, turn)) BackupEnding.Saved else BackupEnding.Failed
            DocumentContent.SOMETHING -> replace(document, source, turn)
            DocumentContent.UNKNOWN -> BackupEnding.PlaceRefused
        }

    private fun replace(
        document: BackupDocument,
        source: () -> InputStream?,
        turn: SaveTurn,
    ): BackupEnding {
        if (!turn.isAwaited()) return BackupEnding.Failed
        return when (val beside = document.makeBeside()) {
            Beside.Refused -> BackupEnding.NameTaken
            Beside.Failed -> BackupEnding.Failed
            is Beside.Made -> alone(beside.document) { replace(document, beside.document, source, turn) }
        }
    }

    /** A delete stalled inside the provider can still take a newer backup saved to that path through another provider meanwhile. */
    private fun replace(
        older: BackupDocument,
        beside: BackupDocument,
        source: () -> InputStream?,
        turn: SaveTurn,
    ): BackupEnding {
        val isKept = isFresh(beside, turn) && write(beside, source, turn)
        if (!isKept) return BackupEnding.Failed
        older.delete()
        beside.takeName()
        return BackupEnding.Saved
    }

    /** A document just made that will not say it is empty is never written to, and is deleted unless something has filled it since. */
    private fun isFresh(
        made: BackupDocument,
        turn: SaveTurn,
    ): Boolean {
        val content = made.content()
        if (content == DocumentContent.UNKNOWN && turn.isAwaited()) made.delete()
        return content == DocumentContent.NOTHING
    }

    /** Fills an empty document and reads it back; one not kept is deleted, by a late save only if it holds just the start of its backup. */
    private fun write(
        document: BackupDocument,
        source: () -> InputStream?,
        turn: SaveTurn,
    ): Boolean =
        reached(source).use { own ->
            val pieces = { source()?.let { GuardedBytes(it, turn::isAwaited) } }
            val transfer = transferBackup(Long.MAX_VALUE, pieces) { if (turn.isAwaited()) document.write() else null }
            val isVerified = transfer == BackupTransfer.Copied && sameBytes(source, document::read)
            val isKept = isVerified && turn.keep()
            if (!isKept && (turn.isAwaited() || document.holdsOnlyTheStartOf(own))) document.delete()
            isKept
        }
}

/** The backup is a stream opened before the save began, since the app deletes its copy as soon as the reader is told. */
private fun BackupDocument.holdsOnlyTheStartOf(backup: InputStream?): Boolean =
    when (content()) {
        DocumentContent.NOTHING -> true
        DocumentContent.SOMETHING -> backup != null && size()?.let { it == reached { lengthAtTheStartOf(backup) } } == true
        DocumentContent.UNKNOWN -> false
    }

private fun PickedDocument.lengthAtTheStartOf(backup: InputStream): Long? = read()?.use { lengthOfStart(backup, it) }
