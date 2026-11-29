package app.omnileaf

import android.app.Notification

internal sealed interface UpdateNoticeBody {
    data object None : UpdateNoticeBody

    data class Wrapped(
        val headline: String,
    ) : UpdateNoticeBody

    companion object {
        fun of(release: PublishedRelease): UpdateNoticeBody = release.headline?.let(::Wrapped) ?: None
    }
}

internal interface NoticeLines {
    fun collapsed(text: String)

    fun expanded(text: String)
}

internal fun UpdateNoticeBody.writeTo(lines: NoticeLines) {
    when (this) {
        UpdateNoticeBody.None -> {
            Unit
        }

        is UpdateNoticeBody.Wrapped -> {
            lines.collapsed(headline)
            lines.expanded(headline)
        }
    }
}

internal fun Notification.Builder.withBody(body: UpdateNoticeBody): Notification.Builder {
    val builder = this
    body.writeTo(
        object : NoticeLines {
            override fun collapsed(text: String) {
                builder.setContentText(text)
            }

            override fun expanded(text: String) {
                builder.setStyle(Notification.BigTextStyle().bigText(text))
            }
        },
    )
    return builder
}
