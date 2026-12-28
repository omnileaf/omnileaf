package app.omnileaf.folderaccess

import java.io.Closeable
import java.util.concurrent.ConcurrentHashMap

/** Keeps the transfers of each cloud app apart, so one that never answers holds up the documents of no other. */
internal class AppTransfers<D : Closeable>(
    private val helperOf: (app: String) -> TransferHelper<D>,
) {
    private val kept = ConcurrentHashMap<String, Transfers<D>>()

    fun of(app: String): Transfers<D> = kept.computeIfAbsent(app) { Transfers(helperOf(it)) }
}
