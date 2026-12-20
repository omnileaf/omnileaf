package app.omnileaf

import java.time.Duration

/** A copy into the app's cache that finishes after its limit is deleted, since the app stopped waiting for it and let go of the file. */
internal fun timedCopy(
    steps: TimedSteps,
    limit: Duration,
    copy: () -> BackupTransfer,
    discard: () -> Unit,
): BackupTransfer = steps.run(limit, copy) { discard() } ?: BackupTransfer.Failed

/** A save that stalls past its limit is reported failed, and the document it kept is deleted only if the stalled step ever returns. */
internal fun timedSave(
    steps: TimedSteps,
    limit: Duration,
    save: () -> BackupTransfer,
    discard: () -> Unit,
): BackupTransfer = steps.run(limit, save) { late -> if (late == BackupTransfer.Copied) discard() } ?: BackupTransfer.Failed
