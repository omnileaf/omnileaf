package app.omnileaf

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.WebView
import androidx.core.graphics.createBitmap
import androidx.core.graphics.get
import androidx.core.graphics.toColorInt
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

private const val DRAW_TIMEOUT_MS = 4_000L
private const val MAX_EDGE = 1_024
private const val MAX_PNG_BYTES = 1_048_576
private const val FRAME_EDGE_LIMIT = 64
private const val RGB_HEX_DIGITS = 6
private const val PNG_QUALITY = 100
private const val ANTIALIASED_EDGE = 1

internal data class EncodedReportFrame(
    val png: ByteArray,
    val preview: String,
)

/** Chromium's visual-state callback means the next WebView draw includes the DOM committed before the request. */
internal fun MainActivity.captureReportFrame(
    frame: ReportFrame,
    complete: (EncodedReportFrame?) -> Unit,
) {
    val view = reportWebView ?: return complete(null)
    val handler = Handler(Looper.getMainLooper())
    var finished = false

    fun finish(png: EncodedReportFrame?) {
        if (finished) return
        finished = true
        complete(png)
    }

    val timeout = Runnable { finish(null) }
    handler.postDelayed(timeout, DRAW_TIMEOUT_MS)

    fun stillWaiting(): Boolean = !finished && reportWebView === view && reportScreenshots.isWaitingFor(frame)

    fun draw() {
        if (!stillWaiting()) return finish(null)
        val bitmap = runCatching { view.maskedReportBitmap(frame.id) }.getOrNull() ?: return finish(null)
        val scheduled =
            encodeReportFrame(bitmap) { encoded ->
                handler.post {
                    handler.removeCallbacks(timeout)
                    finish(encoded.takeIf { stillWaiting() })
                }
            }
        if (!scheduled) finish(null)
    }

    view.postVisualStateCallback(
        0,
        object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) {
                handler.post { draw() }
            }
        },
    )
}

private fun encodeReportFrame(
    bitmap: Bitmap,
    complete: (EncodedReportFrame?) -> Unit,
): Boolean {
    val scheduled =
        runReportWork {
            val result =
                runCatching {
                    bitmap.reportPng()?.let { png -> EncodedReportFrame(png, Base64.encodeToString(png, Base64.NO_WRAP)) }
                }
            bitmap.recycle()
            complete(result.getOrNull())
        }
    if (!scheduled) bitmap.recycle()
    return scheduled
}

private fun WebView.maskedReportBitmap(id: String): Bitmap? {
    if (width <= 0 || height <= 0) return null
    val scale = minOf(1f, MAX_EDGE.toFloat() / maxOf(width, height))
    val bitmap = createBitmap((width * scale).roundToInt().coerceAtLeast(1), (height * scale).roundToInt().coerceAtLeast(1))
    try {
        val canvas = Canvas(bitmap)
        canvas.scale(scale, scale)
        draw(canvas)

        val top = bitmap.reportFrameEdge("#${id.take(RGB_HEX_DIGITS)}".toColorInt(), fromTop = true)
        val bottom = bitmap.reportFrameEdge("#${id.takeLast(RGB_HEX_DIGITS)}".toColorInt(), fromTop = false)
        return cropReportFrame(bitmap, top, bottom)
    } finally {
        bitmap.recycle()
    }
}

/** Fractional WebView scaling blends the first non-matching row at each edge with the marker band. */
private fun cropReportFrame(
    bitmap: Bitmap,
    top: Int,
    bottom: Int,
): Bitmap? {
    val from = top + ANTIALIASED_EDGE
    val height = bitmap.height - from - bottom - ANTIALIASED_EDGE
    return if (top > 0 && bottom > 0 && height > 0) {
        Bitmap.createBitmap(bitmap, 0, from, bitmap.width, height)
    } else {
        null
    }
}

private fun Bitmap.reportPng(): ByteArray? {
    val png = ByteArrayOutputStream()
    val encoded = compress(Bitmap.CompressFormat.PNG, PNG_QUALITY, png)
    return if (encoded && png.size() <= MAX_PNG_BYTES) png.toByteArray() else null
}

private fun Bitmap.reportFrameEdge(
    colour: Int,
    fromTop: Boolean,
): Int {
    val middle = width / 2
    val quarter = middle / 2
    val columns = listOf(quarter, middle, middle + quarter)
    val search = 0 until minOf(height, FRAME_EDGE_LIMIT)
    return search.firstOrNull { offset ->
        val row = if (fromTop) offset else height - 1 - offset
        columns.any { this[it, row] != colour }
    } ?: 0
}
