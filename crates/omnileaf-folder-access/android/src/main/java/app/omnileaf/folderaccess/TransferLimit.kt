package app.omnileaf.folderaccess

import java.time.Duration

/** Asking a provider for anything but bytes takes well under a second on a local folder, so a minute bounds a slow one. */
private val STEP_LIMIT: Duration = Duration.ofMinutes(1)

/** The pace a transfer's limit allows for, beside the minute that opening, syncing and reading back share. */
private const val SLOWEST_WRITE_BYTES_PER_SECOND = 256L * 1024

/** A minute for the step and a second for every 256 KiB moved, so a slow provider still finishes and a stalled one ends. */
public fun transferLimit(bytes: Long): Duration = STEP_LIMIT.plusSeconds(bytes / SLOWEST_WRITE_BYTES_PER_SECOND)

/** How much sooner the last answer is given up on, so a silent provider's unfinished file is deleted once, by the write itself. */
private const val CLEANING_UP_SECONDS = 5L

/** How long the answer that ends a write may take, a little less than whoever waits for the whole transfer allows it. */
internal fun lastAnswerLimit(bytes: Long): Duration = transferLimit(bytes).minusSeconds(CLEANING_UP_SECONDS)
