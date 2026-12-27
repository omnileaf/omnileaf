package app.omnileaf

import android.app.NotificationManager
import org.junit.Assert.assertEquals
import org.junit.Test

private data class MadeChannel(
    val name: String,
    val importance: Int,
)

private class MemoryNoticeChannels : NoticeChannels {
    val made = mutableMapOf<String, MadeChannel>()

    override fun importanceOf(id: String): Int? = made[id]?.importance

    /** Android keeps the importance a channel was first made with, whatever a later one asks for. */
    override fun make(
        id: String,
        name: String,
        importance: Int,
    ) {
        made[id] = MadeChannel(name, made[id]?.importance ?: importance)
    }
}

class BackupNoticeChannelsTest {
    private val held = MemoryNoticeChannels()
    private var language = "en"
    private val channels = BackupNoticeChannels(held, BackupNoticeWords(MemoryUpdateStore()) { "${it.id} $language" })

    @Test
    fun `makes a quiet channel for progress and one that sounds for results`() {
        channels.forProgress()
        channels.forResults()

        assertEquals(
            mapOf(
                "backup_progress" to MadeChannel("progressChannel en", NotificationManager.IMPORTANCE_LOW),
                "backup_results" to MadeChannel("resultsChannel en", NotificationManager.IMPORTANCE_DEFAULT),
            ),
            held.made,
        )
    }

    @Test
    fun `makes no channel by asking whether a result may be shown`() {
        val importance = channels.importanceOfResults()

        assertEquals(NotificationManager.IMPORTANCE_DEFAULT to emptySet<String>(), importance to held.made.keys)
    }

    @Test
    fun `answers that results are turned off once the person has done so`() {
        held.make("backup_results", "resultsChannel en", NotificationManager.IMPORTANCE_NONE)

        assertEquals(NotificationManager.IMPORTANCE_NONE, channels.importanceOfResults())
    }

    @Test
    fun `names a channel again in another language, and makes none nothing was posted to`() {
        channels.forResults()
        language = "de"

        channels.rename()

        assertEquals(mapOf("backup_results" to MadeChannel("resultsChannel de", NotificationManager.IMPORTANCE_DEFAULT)), held.made)
    }
}
