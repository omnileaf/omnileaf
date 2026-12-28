package app.omnileaf

/** Delays that end only as a test lets time pass. */
internal class HandDelays : Delays {
    private class Waiting(
        val endsAt: Long,
        val action: () -> Unit,
    )

    private var now = 0L
    private var waiting = emptyList<Waiting>()

    override fun start(
        waitMs: Long,
        action: () -> Unit,
    ): () -> Unit {
        val started = Waiting(now + waitMs, action)
        waiting = waiting + started
        return { waiting = waiting - started }
    }

    fun pass(ms: Long) {
        now += ms
        val (ended, left) = waiting.partition { it.endsAt <= now }
        waiting = left
        ended.sortedBy(Waiting::endsAt).forEach { it.action() }
    }
}
