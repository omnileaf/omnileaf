package app.omnileaf

import java.time.Duration

/** A copy into the app's cache that finishes after its limit is deleted, since the app stopped waiting for it and let go of the file. */
internal fun timedCopy(
    steps: TimedSteps,
    limit: Duration,
    copy: () -> BackupTransfer,
    discard: () -> Unit,
): BackupTransfer = steps.run(limit, copy) { discard() } ?: BackupTransfer.Failed
