package app.omnileaf.folderaccess

import kotlinx.coroutines.runBlocking
import java.io.Closeable
import java.io.IOException

/** Hands [theirs] to a helper and keeps [ours], which nobody else would close if the helper never got the other end. */
internal fun <S : Closeable, T> handOver(
    ours: S,
    theirs: S,
    hand: suspend (S) -> Unit,
    keep: (S) -> T,
): T {
    var isKept = false
    try {
        theirs.use { runBlocking { hand(it) } }
        return keep(ours).also { isKept = true }
    } catch (error: HelperEnded) {
        throw IOException(error)
    } catch (error: CallTimedOut) {
        throw IOException(error)
    } finally {
        if (!isKept) ours.close()
    }
}
