package app.omnileaf

import java.io.InputStream

/** The backup engine's JNI entries, which load the app's native library on first use, so the job runs without the rest of the app. */
internal object NativeBackup {
    init {
        System.loadLibrary("omnileaf_app")
    }

    @JvmStatic
    external fun backUpIfDue(
        dataFolder: String,
        homes: BackupHomes,
        madeAtMs: Long,
        utcOffsetMinutes: Int,
        device: String,
    ): Int

    @JvmStatic
    external fun periodMs(dataFolder: String): Long

    /** When automatic backups that are on began to fail, or a negative number while they do not. */
    @JvmStatic
    external fun failingSinceMs(
        dataFolder: String,
        nowMs: Long,
    ): Long

    /** Answers one request about the backup folders, as JSON in and out, the request sent with who asks and when. */
    @JvmStatic
    external fun answer(
        dataFolder: String,
        homes: BackupHomes,
        asked: String,
    ): String?

    /** The BLAKE3 digest in hex of what [stream] still holds, or null once it fails to read. */
    @JvmStatic
    external fun digest(stream: InputStream): String?

    /** Hands [watch] over to be told how the backup work goes, which the engine side does by the name of its method. */
    @JvmStatic
    external fun followWork(watch: BackupWorkWatch)
}
