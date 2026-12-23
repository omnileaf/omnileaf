package app.omnileaf

import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

internal const val PANEL_FILE_NAME = "Omnileaf panel.png"

/** Long enough to choose an app and write a message in it before that app reads the picture. */
internal val SHARE_LIFETIME = 5.minutes
private const val SHARES_AT_ONCE = 8

/** One file per share, each in a folder no other share has used or will use, so a link given out only ever leads to its own crop. */
internal class PanelShares(
    private val root: File,
    private val now: () -> Long,
    private val revoke: (File) -> Unit,
) {
    /** Answers null when too many shares are still open or the file could not be written. */
    @Synchronized
    fun stage(png: ByteArray): File? {
        prune()
        if (folders().size >= SHARES_AT_ONCE) return null
        val folder = File(root, UUID.randomUUID().toString())
        val file = File(folder, PANEL_FILE_NAME)
        return try {
            if (!folder.mkdirs()) throw IOException("make the folder of a share")
            file.writeBytes(png)
            file
        } catch (_: IOException) {
            folder.deleteRecursively()
            null
        }
    }

    @Synchronized
    fun remove(file: File) {
        revoke(file)
        file.parentFile?.deleteRecursively()
    }

    /** Removes every share past its lifetime and answers how long the others still have. */
    @Synchronized
    fun prune(): Map<File, Duration> =
        folders()
            .associate { folder -> File(folder, PANEL_FILE_NAME) to left(folder) }
            .filter { (file, left) ->
                val isOpen = left.isPositive()
                if (!isOpen) remove(file)
                isOpen
            }

    /** A folder dated in the future, after the clock was set back, still ends within one lifetime. */
    private fun left(folder: File): Duration = SHARE_LIFETIME - (now() - folder.lastModified()).coerceAtLeast(0).milliseconds

    private fun folders(): List<File> = root.listFiles().orEmpty().toList()
}

/** Opens the share sheet only while the preview may still leave, and removes the file when no sheet opened. */
internal fun sharePanel(
    file: File,
    mayLeave: () -> Boolean,
    shares: PanelShares,
    openSheet: (File) -> Boolean,
): PanelEnding {
    val ending =
        when {
            !mayLeave() -> PanelEnding.Expired
            openSheet(file) -> PanelEnding.Shared
            else -> PanelEnding.Failed
        }
    if (ending != PanelEnding.Shared) shares.remove(file)
    return ending
}
