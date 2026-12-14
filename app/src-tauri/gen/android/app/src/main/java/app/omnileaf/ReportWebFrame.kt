package app.omnileaf

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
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

/** Chromium's visual-state callback means the next WebView draw includes the DOM committed before the request. */
internal fun MainActivity.captureReportFrame(
    id: String,
    complete: (ByteArray?) -> Unit,
) {
    val view = reportWebView ?: return complete(null)
    val handler = Handler(Looper.getMainLooper())
    var finished = false

    fun finish(png: ByteArray?) {
        if (finished) return
        finished = true
        complete(png)
    }

    val timeout = Runnable { finish(null) }
    handler.postDelayed(timeout, DRAW_TIMEOUT_MS)
    view.postVisualStateCallback(
        0,
        object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) {
                handler.post {
                    handler.removeCallbacks(timeout)
                    if (!finished) {
                        finish(if (reportWebView === view) view.maskedReportPng(id) else null)
                    }
                }
            }
        },
    )
}

private fun WebView.maskedReportPng(id: String): ByteArray? {
    if (width <= 0 || height <= 0) return null
    val scale = minOf(1f, MAX_EDGE.toFloat() / maxOf(width, height))
    val bitmap = createBitmap((width * scale).roundToInt().coerceAtLeast(1), (height * scale).roundToInt().coerceAtLeast(1))
    try {
        val canvas = Canvas(bitmap)
        canvas.scale(scale, scale)
        draw(canvas)

        val top = bitmap.reportFrameEdge("#${id.take(RGB_HEX_DIGITS)}".toColorInt(), fromTop = true)
        val bottom = bitmap.reportFrameEdge("#${id.takeLast(RGB_HEX_DIGITS)}".toColorInt(), fromTop = false)
        return if (top > 0 && bottom > 0 && top + bottom < bitmap.height) {
            val cropped = Bitmap.createBitmap(bitmap, 0, top, bitmap.width, bitmap.height - top - bottom)
            try {
                cropped.reportPng()
            } finally {
                cropped.recycle()
            }
        } else {
            null
        }
    } finally {
        bitmap.recycle()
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
