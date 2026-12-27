package app.omnileaf

import android.content.Context
import android.os.Build
import org.json.JSONObject
import java.time.Instant
import java.time.ZonedDateTime

private const val SECONDS_PER_MINUTE = 60

/** What the engine does for automatic backups, each on the thread that asks. */
internal interface BackupEngine {
    fun backUpIfDue(now: ZonedDateTime): Int

    fun answer(
        request: String,
        now: ZonedDateTime,
    ): String?

    fun periodMs(): Long

    /** When automatic backups that are on began to fail, or null while they do not. */
    fun failingSince(now: ZonedDateTime): Instant?
}

internal class NativeBackupEngine(
    private val context: Context,
) : BackupEngine {
    private val dataFolder: String = context.applicationInfo.dataDir

    override fun backUpIfDue(now: ZonedDateTime): Int =
        NativeBackup.backUpIfDue(
            dataFolder,
            TreeBackupHomes(context),
            now.toInstant().toEpochMilli(),
            now.offset.totalSeconds / SECONDS_PER_MINUTE,
            Build.MODEL,
        )

    override fun answer(
        request: String,
        now: ZonedDateTime,
    ): String? {
        val asked =
            JSONObject()
                .put("madeAtMs", now.toInstant().toEpochMilli())
                .put("utcOffsetMinutes", now.offset.totalSeconds / SECONDS_PER_MINUTE)
                .put("device", Build.MODEL)
                .put("request", JSONObject(request))
        return NativeBackup.answer(dataFolder, TreeBackupHomes(context), asked.toString())
    }

    override fun periodMs(): Long = NativeBackup.periodMs(dataFolder)

    override fun failingSince(now: ZonedDateTime): Instant? =
        NativeBackup.failingSinceMs(dataFolder, now.toInstant().toEpochMilli()).takeIf { it >= 0 }?.let(Instant::ofEpochMilli)
}
