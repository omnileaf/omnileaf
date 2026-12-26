package app.omnileaf.folderaccess

private class OpenPicker<Screen>(
    var screen: Screen?,
    val giveUp: () -> Unit,
)

/**
 * The system pickers still waiting for an answer, each with the screen Android will hand it to, and gives up those whose
 * screen can no longer get one.
 */
internal class OpenPickers<Screen : Any> {
    private val open = mutableMapOf<Long, OpenPicker<Screen>>()

    fun opened(
        picker: Long,
        screen: Screen,
        giveUp: () -> Unit,
    ) {
        open[picker] = OpenPicker(screen, giveUp)
    }

    /** Whether [picker] was still waiting, which one given up no longer is. */
    fun answered(picker: Long): Boolean = open.remove(picker) != null

    /** A rebuilt screen gets the answers of the one before it, and a new one shows that no earlier screen is coming back. */
    fun screenMade(
        screen: Screen,
        isRebuilt: Boolean,
    ) {
        if (isRebuilt) {
            open.values.filter { it.screen == null }.forEach { it.screen = screen }
        } else {
            giveUpThose { it !== screen }
        }
    }

    /** Android may still rebuild a screen it destroyed on its own account, so only one closed for good gives its pickers up. */
    fun screenDestroyed(
        screen: Screen,
        isClosedForGood: Boolean,
    ) {
        if (isClosedForGood) {
            giveUpThose { it === screen }
        } else {
            open.values.filter { it.screen === screen }.forEach { it.screen = null }
        }
    }

    private fun giveUpThose(areLost: (Screen?) -> Boolean) {
        val lost = open.filterValues { areLost(it.screen) }
        open.keys.removeAll(lost.keys)
        lost.values.forEach { it.giveUp() }
    }
}
