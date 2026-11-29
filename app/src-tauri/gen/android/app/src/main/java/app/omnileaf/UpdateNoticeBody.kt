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

internal fun Notification.Builder.withBody(body: UpdateNoticeBody): Notification.Builder =
    when (body) {
        UpdateNoticeBody.None -> this
        is UpdateNoticeBody.Wrapped -> setContentText(body.headline).setStyle(Notification.BigTextStyle().bigText(body.headline))
    }
