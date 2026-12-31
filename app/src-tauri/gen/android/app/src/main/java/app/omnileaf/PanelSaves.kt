package app.omnileaf

import java.time.Duration
import java.util.concurrent.ConcurrentHashMap

/** Saves panels so that a document is written, emptied or deleted by one save at a time, one the reader was told had failed included. */
internal class PanelSaves(
    private val steps: TimedSteps = TimedSteps(),
) {
    /** The documents a stalled save may still touch once its provider answers. */
    private val underWay: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** Closes [png] once nothing can read it any more, which for a stalled save is after this has answered. */
    fun save(
        panel: PickedPanel.Usable,
        png: PanelPng?,
        limit: Duration,
        isLive: () -> Boolean,
    ): PanelEnding {
        val turn = SaveTurn()
        val older = OldFile()
        val permission = SavePermission(isLive, turn::isAwaited)
        val ending =
            steps.run(limit, {
                png.use {
                    alone(panel.document) {
                        savePanel(panel, png, permission, older).also { if (it == PanelEnding.Saved) turn.keep() }
                    } ?: PanelEnding.Failed
                }
            })
        return ending ?: if (turn.giveUp()) older.endingOnceGivenUp() else PanelEnding.Saved
    }

    fun discard(
        panel: PickedPanel.Usable,
        limit: Duration,
    ) {
        steps.run(limit, { alone(panel.document, panel::discard) })
    }

    private fun <T> alone(
        document: PickedDocument,
        step: () -> T,
    ): T? {
        if (!underWay.add(document.id)) return null
        return try {
            step()
        } finally {
            underWay.remove(document.id)
        }
    }
}
