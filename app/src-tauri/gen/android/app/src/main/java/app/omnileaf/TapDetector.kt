package app.omnileaf

import android.content.Context
import android.os.SystemClock
import android.view.GestureDetector
import android.view.MotionEvent
import java.time.Instant

private fun touchedAt(event: MotionEvent): Instant = Instant.now().minusMillis(SystemClock.uptimeMillis() - event.downTime)

/** Tells when each finger lifted where it was put down came down, however long it stayed, and tells of none that scrolled. */
internal fun tapDetector(
    context: Context,
    onTap: (touchedAt: Instant) -> Unit,
): GestureDetector {
    val listener =
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapUp(event: MotionEvent): Boolean {
                onTap(touchedAt(event))
                return false
            }
        }
    return GestureDetector(context, listener).apply {
        setIsLongpressEnabled(false)
        setOnDoubleTapListener(null)
    }
}
