package app.omnileaf

/** The approved crop that may leave the app, answered by the Rust side, which takes it back as soon as its page is hidden or closed. */
internal interface PanelPreviews {
    /** The exact bytes the reader was shown, or null once the preview was taken back. */
    fun png(token: String): ByteArray?

    fun isLive(token: String): Boolean
}

/** The JNI entries of the previews, whose library the app loads before any screen of it shows. */
internal object NativePanelPreviews : PanelPreviews {
    init {
        System.loadLibrary("omnileaf_app")
    }

    external override fun png(token: String): ByteArray?

    external override fun isLive(token: String): Boolean

    external fun revoke()
}
