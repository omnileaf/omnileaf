package app.omnileaf

import java.io.InputStream
import java.security.DigestInputStream
import java.security.MessageDigest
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

    /** Makes an empty document in the same folder, or null where the app may not or the provider cannot vouch for what it stores. */
    fun makeBeside(): BackupDocument?

    /** Gives a document made beside another that one's name once it is free, and leaves it as it is where that fails. */
    fun takeName()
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
        val beside = document.makeBeside() ?: return BackupEnding.NameTaken
        return alone(beside) {
            when {
                beside.content() != DocumentContent.NOTHING -> {
                    BackupEnding.NameTaken
                }

                write(beside, source, turn) -> {
                    document.delete()
                    beside.takeName()
                    BackupEnding.Saved
                }

                else -> {
                    BackupEnding.Failed
                }
            }
        }
    }

    /** Fills an empty document and reads it back; one not kept is deleted, by a late save only if it holds just what that save wrote. */
    private fun write(
        document: BackupDocument,
        source: () -> InputStream?,
        turn: SaveTurn,
    ): Boolean {
        val written = MessageDigest.getInstance(DIGEST)
        val pieces = { source()?.let { GuardedBytes(DigestInputStream(it, written), turn::isAwaited) } }
        val transfer = transferBackup(Long.MAX_VALUE, pieces) { if (turn.isAwaited()) document.write() else null }
        val isVerified = transfer == BackupTransfer.Copied && sameBytes(source, document::read)
        val isKept = isVerified && turn.keep()
        if (!isKept && (turn.isAwaited() || document.holdsOnly(written.digest()))) document.delete()
        return isKept
    }
}

private const val DIGEST = "SHA-256"

/** A document that cannot be read whole counts as holding something else. */
private fun PickedDocument.holdsOnly(digest: ByteArray): Boolean =
    when (content()) {
        DocumentContent.NOTHING -> true
        DocumentContent.SOMETHING -> reached { digestOf(this) }.contentEquals(digest)
        DocumentContent.UNKNOWN -> false
    }

private fun digestOf(document: PickedDocument): ByteArray? {
    val digest = MessageDigest.getInstance(DIGEST)
    val bytes = document.read() ?: return null
    DigestInputStream(bytes, digest).use {
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        while (it.read(buffer) >= 0) Unit
    }
    return digest.digest()
}
