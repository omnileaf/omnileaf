package app.omnileaf

/** The bar's full length; a bar never carries bytes, which would tell a backup's size. */
internal const val FULL_BAR = 1000

private val BAR_RANGE = 0..FULL_BAR
private const val OUTCOMES = 2
private const val FAILED = 1

/** The backup work a notification may tell of, by the numbers the engine side calls it. */
internal enum class NoticedWork {
    GETTING_FILE,
    RESTORING,
    UNDOING,
    BACKING_UP,
    SAVING_COPY,
}

/** Work under way, with how far its bar is filled, or no length while its end is not known. */
internal data class WorkProgress(
    val work: NoticedWork,
    val bar: Int?,
)

internal data class WorkResult(
    val work: NoticedWork,
    val hasFailed: Boolean,
)

/** The backup work as the engine side tells it: numbers alone, so nothing of the library can reach a notification. */
internal data class BackupWorkTold(
    val running: WorkProgress?,
    val results: Set<WorkResult>,
) {
    companion object {
        val NOTHING = BackupWorkTold(null, emptySet())

        /** Each result is its work's number doubled, and one more for a failure. */
        fun of(
            running: Int,
            bar: Int,
            results: IntArray,
        ): BackupWorkTold =
            BackupWorkTold(
                running = NoticedWork.entries.getOrNull(running)?.let { WorkProgress(it, bar.takeIf(BAR_RANGE::contains)) },
                results = results.toList().mapNotNull(::resultOf).toSet(),
            )

        private fun resultOf(number: Int): WorkResult? =
            NoticedWork.entries.getOrNull(Math.floorDiv(number, OUTCOMES))?.let { WorkResult(it, hasFailed = number % OUTCOMES == FAILED) }
    }
}
