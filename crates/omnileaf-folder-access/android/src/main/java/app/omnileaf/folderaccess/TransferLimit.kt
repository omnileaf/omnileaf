package app.omnileaf.folderaccess

import java.time.Duration

/** Asking a provider for anything but bytes takes well under a second on a local folder, so a minute bounds a slow one. */
private val STEP_LIMIT: Duration = Duration.ofMinutes(1)

/** A provider that takes a backup at least this fast has it written and synced before its write counts as failed. */
private const val SLOWEST_WRITE_BYTES_PER_SECOND = 256L * 1024

/** A minute for the step and a second for every 256 KiB moved, so a slow provider still finishes and a stalled one ends. */
public fun transferLimit(bytes: Long): Duration = STEP_LIMIT.plusSeconds(bytes / SLOWEST_WRITE_BYTES_PER_SECOND)
