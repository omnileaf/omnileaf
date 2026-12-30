package app.omnileaf.testcloud

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import java.io.File

/** What a cloud app does with the bytes it is asked for or given. */
internal enum class Mood {
    ANSWERS,

    /** Neither answers nor fails, for as long as it is in this mood. */
    SILENT,

    /** Takes every byte and then fails to store them. */
    CANNOT_SYNC,

    /** Stores another byte than the first it was given. */
    CHANGES_BYTES,

    /** Saves another file under each name a file is to get, just before it gets it, and then numbers it. */
    TAKES_NAMES,
}

/** A mood outlives the process, which Android may end at any time. */
internal class CloudMoods(
    context: Context,
    cloud: String,
) {
    private val kept = File(context.filesDir, "$cloud.mood")

    fun now(): Mood = if (kept.exists()) Mood.valueOf(kept.readText()) else Mood.ANSWERS

    fun change(mood: Mood) = kept.writeText(mood.name)

    fun waitOutSilence() {
        while (now() == Mood.SILENT) Thread.sleep(SILENCE_STEP_MS)
    }

    private companion object {
        const val SILENCE_STEP_MS = 50L
    }
}

/** Shows or hides both cloud apps, or puts one in a mood, as `am broadcast` asks. */
class CloudControl : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        intent.getStringExtra("cloud")?.let { cloud ->
            CloudMoods(context, cloud).change(Mood.valueOf(checkNotNull(intent.getStringExtra("mood"))))
        }
        if (intent.hasExtra("shown")) show(context, intent.getBooleanExtra("shown", false))
    }

    private fun show(
        context: Context,
        isShown: Boolean,
    ) {
        val state =
            if (isShown) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
        for (cloud in listOf(FirstCloud::class.java, SecondCloud::class.java)) {
            context.packageManager.setComponentEnabledSetting(ComponentName(context, cloud), state, PackageManager.DONT_KILL_APP)
        }
    }
}
