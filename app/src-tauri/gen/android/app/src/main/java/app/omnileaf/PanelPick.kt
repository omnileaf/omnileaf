package app.omnileaf

import app.omnileaf.folderaccess.transferLimit
import java.time.Duration

/** Long for the one answer a name takes, and short enough to wait for before the save that goes on without it. */
private const val NAME_SECONDS = 5L

/** What the reader picked and the name its provider listed it under, or null where it gave none in time. */
internal class PanelPick(
    val panel: PickedPanel,
    val name: String?,
)

/** Null when the provider did not even say what the document holds. */
internal fun TimedSteps.panelPick(
    document: PickedDocument,
    isFromPicker: () -> Boolean,
    listedName: () -> String?,
    nameLimit: Duration = Duration.ofSeconds(NAME_SECONDS),
): PanelPick? {
    val panel = run(transferLimit(0), { document.picked(isFromPicker) }) ?: return null
    val name = if (panel is PickedPanel.Usable) run(nameLimit, { reached(listedName) }) else null
    return PanelPick(panel, name)
}
